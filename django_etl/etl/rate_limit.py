"""A small per-visitor request limit, and the one-at-a-time lock for the optimiser.

The whole site runs on one small server (512 MB, one web process), so a
crawler looping over an endpoint that calls FPL or runs a solve can take it
down for everyone. This keeps a counter per visitor IP in the cache: a fixed
window, no extra dependency. The limits are set well above what a person
browsing the site reaches.

If the cache is down the limiter lets the request through (fails open): a
Redis outage must not turn every page into an error.
"""
from __future__ import annotations

import ipaddress
import logging
import threading
import time
import uuid
from functools import wraps

from django.core.cache import cache
from django.http import JsonResponse

logger = logging.getLogger(__name__)

# Where the visitor's address is. Every hostname of this service (the custom
# domains and the onrender.com one) is served through Cloudflare, Render's
# edge, which overwrites CF-Connecting-IP with the address it saw: a visitor
# cannot choose it. X-Forwarded-For is deliberately NOT read, because its first
# entry is whatever the caller typed. Without the header (local runs, tests)
# the socket address is used.
IP_HEADERS = ("HTTP_CF_CONNECTING_IP",)


def _clean_ip(value: str | None) -> str | None:
    """A normalised address, or None if the text is not one. An IPv6 visitor is
    counted by /64 network, since one connection hands out a whole /64."""
    try:
        ip = ipaddress.ip_address((value or "").strip())
    except ValueError:
        return None
    if ip.version == 6:
        if ip.ipv4_mapped:
            return str(ip.ipv4_mapped)
        return str(ipaddress.ip_network((int(ip) >> 64 << 64, 64)).network_address) + "/64"
    return str(ip)


def client_ip(request) -> str:
    for header in IP_HEADERS:
        ip = _clean_ip(request.META.get(header, "").split(",")[0])
        if ip:
            return ip
    return _clean_ip(request.META.get("REMOTE_ADDR")) or "unknown"


_last_warning = 0.0


def _warn_cache_down(what: str, exc: Exception) -> None:
    """One line a minute at most: during a Redis outage every request lands here."""
    global _last_warning
    now = time.monotonic()
    if _last_warning == 0.0 or now - _last_warning >= 60:
        _last_warning = now
        logger.warning("%s: cache unavailable (%s)", what, type(exc).__name__)


def too_many_requests(message: str, retry_after: int) -> JsonResponse:
    response = JsonResponse({"error": message}, status=429)
    response["Retry-After"] = str(max(1, int(retry_after)))
    return response


def check_rate_limit(request, scope: str, limit: int, window: int, message: str | None = None) -> JsonResponse | None:
    """Count this request against the visitor's allowance for ``scope``.

    Returns a 429 response once more than ``limit`` requests arrived in the
    current ``window`` (seconds), otherwise None.
    """
    now = time.time()
    key = f"rl:{scope}:{client_ip(request)}:{int(now // window)}"
    try:
        cache.add(key, 0, window + 5)
        count = cache.incr(key)
    except Exception as exc:  # cache down, or the key expired between the two calls
        _warn_cache_down("Rate limiter skipped", exc)
        return None
    if count <= limit:
        return None
    return too_many_requests(
        message or "Too many requests from your network. Try again in a moment.",
        window - int(now % window),
    )


def rate_limit(scope: str, limit: int, window: int = 60, message: str | None = None):
    """Decorator: at most ``limit`` requests per ``window`` seconds per visitor IP.
    Views sharing a ``scope`` share one allowance."""
    def decorator(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            return check_rate_limit(request, scope, limit, window, message) or view(request, *args, **kwargs)
        return wrapped
    return decorator


# ------------------------------------------------------------------ optimiser lock

OPTIMISER_BUSY = "The optimiser is busy with another team. Try again in a moment."
_OPTIMISER_LOCK_KEY = "optimize-team:lock"
# Normally the lock is released when the view ends; this only matters if a
# process dies mid-solve. Longer than any request can run (FPL lookups up to
# 20s, a solve capped at 30s, and the web server's own request timeout).
_OPTIMISER_LOCK_SECONDS = 300
_optimiser_process_lock = threading.Lock()


def acquire_optimiser(request) -> bool:
    """Take the single optimiser slot, or return False if a solve is running.

    Two guards: a lock inside this process (the web server is one process with
    two threads, so this alone stops two solves sharing its memory), and a
    cache key so a second process would be held off too. If the cache is down
    the process lock still holds.
    """
    if not _optimiser_process_lock.acquire(blocking=False):
        return False
    token = uuid.uuid4().hex  # so release only ever removes the lock this request took
    try:
        shared = cache.add(_OPTIMISER_LOCK_KEY, token, _OPTIMISER_LOCK_SECONDS)
    except Exception as exc:
        _warn_cache_down("Optimiser cache lock skipped", exc)
        shared = None  # not taken, nothing to release
    if shared is False:
        _optimiser_process_lock.release()
        return False
    request._optimiser_lock = token if shared else "process-only"
    return True


def release_optimiser(request) -> None:
    held = getattr(request, "_optimiser_lock", None)
    if not held:
        return
    request._optimiser_lock = None
    try:
        if held != "process-only" and cache.get(_OPTIMISER_LOCK_KEY) == held:
            cache.delete(_OPTIMISER_LOCK_KEY)
    except Exception as exc:
        _warn_cache_down("Optimiser cache lock not released (it expires by itself)", exc)
    finally:
        _optimiser_process_lock.release()


def one_optimiser_at_a_time(view):
    """Releases the optimiser slot when the view returns or raises. The view
    takes it with ``acquire_optimiser`` only once it knows it has to solve, so
    answers already in the cache are still served while a solve runs."""
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        try:
            return view(request, *args, **kwargs)
        finally:
            release_optimiser(request)
    return wrapped
