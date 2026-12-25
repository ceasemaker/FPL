"""Player availability (team news) from bootstrap-static, kept fresh between daily runs.

The daily pipeline writes every Athlete column at 03:30. Injury flags, news and
prices move all day, and the 15-minute price-tracker pass already downloads the
same bootstrap, so that pass also writes these few columns for the players whose
values changed (see ``price_changes.refresh_price_changes``).

Cached pages that show a flag put ``availability_version()`` in their cache key.
``mark_availability_changed`` moves it, so those pages rebuild on their next
request instead of serving the morning's news until their own timeout. Nothing
here calls ``cache.clear()``: the cache shares its Redis with the Celery queue.

Deliberately not versioned: the price predictor (heavy to build, warmed every
30 minutes by its own task; a version change would throw the warm copy away),
the dream team (a finished gameweek's best eleven;
its prices are decoration and it is rebuilt daily) and the DEFCON and chart-lab
tables (price only, 10 to 30 minute timeouts).
"""
from __future__ import annotations

import time
from decimal import Decimal

from django.core.cache import cache

from .etl_runner import _parse_datetime, _to_decimal

VERSION_KEY = "availability:version"
LANDING_CACHE_KEY = "landing-snapshot"

def _to_int(value):
    """An integer column's value, or None when FPL sent something unreadable.

    One bad value must not fail the whole bulk update and lose every player's news.
    """
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


# Bootstrap key -> how the daily ETL (etl_runner._sync_athletes) stores it. The
# Athlete column has the same name as the bootstrap key.
_CONVERTERS = {
    "status": lambda v: v,
    "news": lambda v: v,
    "news_added": _parse_datetime,
    "chance_of_playing_this_round": _to_int,
    "chance_of_playing_next_round": _to_int,
    "now_cost": _to_int,
    # The price deltas travel with the price: Home's risers and fallers and the
    # price predictor read them next to now_cost.
    "cost_change_event": _to_int,
    "cost_change_event_fall": _to_int,
    "cost_change_start": _to_int,
    "cost_change_start_fall": _to_int,
    "selected_by_percent": _to_decimal,
}
AVAILABILITY_FIELDS = list(_CONVERTERS)
# NOT NULL columns: a null from FPL is skipped rather than stored.
_REQUIRED = {"now_cost", "cost_change_event", "cost_change_event_fall", "cost_change_start", "cost_change_start_fall"}
# Ownership drifts by a tenth of a point for hundreds of players on every pass.
# On its own it neither rebuilds cached pages nor writes the row until it has
# moved this far (percentage points); the daily run stores the exact figure.
_QUIET_FIELDS = {"selected_by_percent"}
OWNERSHIP_STEP = Decimal("0.5")


def availability_fields(element: dict) -> dict:
    """The availability columns for one bootstrap element.

    Only keys FPL actually sent are returned: a missing key must never blank a
    flag the daily run stored. A null for a NOT NULL column is skipped too, and
    so is a value FPL sent that could not be read (a malformed timestamp).
    """
    out = {}
    for name, convert in _CONVERTERS.items():
        if name not in element:
            continue
        value = convert(element[name])
        if value is None and (name in _REQUIRED or element[name] not in (None, "")):
            continue
        out[name] = value
    return out


def changed_fields(athlete, new: dict) -> list[str]:
    """The columns worth writing for this player; empty when the row can be left alone."""
    moved = [name for name, value in new.items() if getattr(athlete, name) != value]
    if moved == ["selected_by_percent"]:
        old, value = athlete.selected_by_percent, new["selected_by_percent"]
        if old is not None and value is not None and abs(value - old) < OWNERSHIP_STEP:
            return []
    return moved


def is_newsworthy(names) -> bool:
    """True when a change should make cached pages rebuild."""
    return any(name not in _QUIET_FIELDS for name in names)


def availability_version() -> int:
    """Part of the cache key of every cached page that shows a flag or price."""
    version = cache.get(VERSION_KEY)
    if version is None:
        # Never set, or dropped by Redis: start a new version rather than fall
        # back to a fixed number that pages cached earlier may still be under.
        cache.add(VERSION_KEY, int(time.time() * 1000), None)
        version = cache.get(VERSION_KEY) or 0
    return version


def mark_availability_changed() -> None:
    """Make cached pages that show flags rebuild on their next request.

    A timestamp rather than a counter, so a version is never used twice.
    """
    cache.set(VERSION_KEY, int(time.time() * 1000), None)
    cache.delete(LANDING_CACHE_KEY)
