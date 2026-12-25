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

# Where the visitor's address is. The site's DNS points straight at Render, and
# Render's own edge is Cloudflare, which overwrites CF-Connecting-IP with the
# address it saw: a visitor cannot choose it. X-Forwarded-For is deliberately
# NOT read (its first entry is whatever the caller typed), and neither is
# True-Client-IP (not established that the edge always overwrites it).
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


def _is_proxy_address(value: str | None) -> bool:
    """True for a socket address that cannot be a visitor: private, loopback,
    link-local or unreadable. Behind Render that is always the proxy."""
    try:
        ip = ipaddress.ip_address((value or "").strip())
    except ValueError:
        return True
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return not ip.is_global


_warned_unidentified = False


def client_ip(request) -> str | None:
    """The visitor's address, or None when there is no trustworthy one.

    None means: no CF-Connecting-IP, and the socket address is the proxy's.
    Counting then would put every visitor in one bucket and lock real people
    out together, so callers must not limit at all in that case.
    """
    global _warned_unidentified
    for header in IP_HEADERS:
        ip = _clean_ip(request.META.get(header, "").split(",")[0])
        if ip:
            return ip
    remote = request.META.get("REMOTE_ADDR")
    if not _is_proxy_address(remote):
        return _clean_ip(remote)
    if not _warned_unidentified:  # once per process
        _warned_unidentified = True
        logger.warning("Rate limiter off: no CF-Connecting-IP header and the socket address is a proxy's, so visitors cannot be told apart")
    return None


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


def _limit_headers(limit: int, remaining: int, scope: str) -> dict[str, str]:
    """What the limiter did, for checking it in production. No address is revealed."""
    return {"X-RateLimit-Limit": str(limit), "X-RateLimit-Remaining": str(max(0, remaining)), "X-RateLimit-Scope": scope}


def _with_headers(response, headers: dict[str, str]):
    if "X-RateLimit-Scope" not in response:  # an inner, stricter limit has already spoken
        for name, value in headers.items():
            response[name] = value
    return response


def _count(request, scope: str, limit: int, window: int, message: str | None) -> tuple[JsonResponse | None, dict[str, str]]:
    """``(429 response or None, headers describing the allowance)``."""
    ip = client_ip(request)
    if ip is None:  # visitors cannot be told apart: limit nobody rather than everybody
        return None, _limit_headers(limit, limit, "unidentified")
    now = time.time()
    key = f"rl:{scope}:{ip}:{int(now // window)}"
    try:
        cache.add(key, 0, window + 5)
        count = cache.incr(key)
    except Exception as exc:  # cache down, or the key expired between the two calls
        _warn_cache_down("Rate limiter skipped", exc)
        return None, {}
    headers = _limit_headers(limit, limit - count, "visitor")
    if count <= limit:
        return None, headers
    refused = too_many_requests(
        message or "Too many requests from your network. Try again in a moment.",
        window - int(now % window),
    )
    return _with_headers(refused, headers), headers


def check_rate_limit(request, scope: str, limit: int, window: int, message: str | None = None) -> JsonResponse | None:
    """Count this request against the visitor's allowance for ``scope``.

    Returns a 429 response once more than ``limit`` requests arrived in the
    current ``window`` (seconds), otherwise None.
    """
    return _count(request, scope, limit, window, message)[0]


def rate_limit(scope: str, limit: int, window: int = 60, message: str | None = None):
    """Decorator: at most ``limit`` requests per ``window`` seconds per visitor IP.
    Views sharing a ``scope`` share one allowance. Every response carries
    X-RateLimit-Limit, X-RateLimit-Remaining and X-RateLimit-Scope (``visitor``,
    or ``unidentified`` when the limit is off because visitors cannot be told apart)."""
    def decorator(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            refused, headers = _count(request, scope, limit, window, message)
            return refused or _with_headers(view(request, *args, **kwargs), headers)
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
