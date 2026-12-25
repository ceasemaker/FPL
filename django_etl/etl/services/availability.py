"""Player availability (team news) from bootstrap-static, kept fresh between daily runs.

The daily pipeline writes every Athlete column at 03:30. Injury flags, news and
prices move all day, and the 15-minute price-tracker pass already downloads the
same bootstrap, so that pass also writes these few columns for the players whose
values changed (see ``price_changes.refresh_price_changes``).

Cached pages that show a flag put ``availability_version()`` in their cache key.
``mark_availability_changed`` moves it, so those pages rebuild on their next
request instead of serving the morning's news until their own timeout. Nothing
here calls ``cache.clear()``: the cache shares its Redis with the Celery queue.
"""
from __future__ import annotations

import time

from django.core.cache import cache

from .etl_runner import _parse_datetime, _to_decimal

VERSION_KEY = "availability:version"
LANDING_CACHE_KEY = "landing-snapshot"

# Bootstrap key -> how the daily ETL (etl_runner._sync_athletes) stores it. The
# Athlete column has the same name as the bootstrap key.
_CONVERTERS = {
    "status": lambda v: v,
    "news": lambda v: v,
    "news_added": _parse_datetime,
    "chance_of_playing_this_round": lambda v: v,
    "chance_of_playing_next_round": lambda v: v,
    "now_cost": lambda v: v,
    "selected_by_percent": _to_decimal,
}
AVAILABILITY_FIELDS = list(_CONVERTERS)
# Ownership drifts for hundreds of players on every pass; on its own it is not
# worth rebuilding every cached page for, so it does not move the version.
_QUIET_FIELDS = {"selected_by_percent"}


def availability_fields(element: dict) -> dict:
    """The availability columns for one bootstrap element.

    Only keys FPL actually sent are returned: a missing key must never blank a
    flag the daily run stored. A null price is skipped too (the column is NOT NULL).
    """
    out = {name: convert(element[name]) for name, convert in _CONVERTERS.items() if name in element}
    if out.get("now_cost", 0) is None:
        del out["now_cost"]
    return out


def changed_fields(athlete, new: dict) -> list[str]:
    return [name for name, value in new.items() if getattr(athlete, name) != value]


def is_newsworthy(names) -> bool:
    """True when a change should make cached pages rebuild."""
    return any(name not in _QUIET_FIELDS for name in names)


def availability_version() -> int:
    """Part of the cache key of every cached page that shows a flag or price."""
    return cache.get(VERSION_KEY) or 0


def mark_availability_changed() -> None:
    """Make cached pages that show flags rebuild on their next request.

    A timestamp rather than a counter: if Redis ever drops the key, a counter
    would restart and could match pages cached under an old number.
    """
    cache.set(VERSION_KEY, int(time.time() * 1000), None)
    cache.delete(LANDING_CACHE_KEY)
