"""Games in progress, read live from the Premier League feed.

Scores, goals and lineups are stored by the nightly sync, so a game that has
kicked off since has nothing stored yet. The Matches calendar and the Match
page ask the feed instead: one request per game for the score and minute, three
more for the Match page's scorers, line-ups, cards, substitutions and team stats,
each cached for a minute (an hour once the game is over). In the 90 minutes before
kick-off the Match page asks for the team sheets alone (one request, cached for
three minutes). The feed being slow or down leaves a game as it was: every
call has a hard deadline, since a timeout per connection attempt can still
add up to a minute when the host's addresses don't answer.
"""
from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from types import SimpleNamespace

from django.core.cache import cache

from .match_goals import goals_from_events

logger = logging.getLogger(__name__)

LIVE_TTL = 60
LIVE_WINDOW = timedelta(hours=18)  # covers a 12:30 kick-off until the 3:30am sync stores the score
NOT_STARTED = {"", "PreMatch", "Postponed", "Abandoned", "Cancelled", "Suspended"}
DEADLINE = 6  # seconds for one feed request, however many addresses it tries
PREMATCH_WINDOW = timedelta(minutes=90)  # team sheets are due about an hour before kick-off
PREMATCH_GRACE = timedelta(hours=3)      # a delayed kick-off: keep the team sheets up
PREMATCH_TTL = 3 * 60
GOOD_TTL = 6 * 3600  # how long the last line-ups answer that had players is kept as a fallback
EVENT_KEYS = ("minute", "period", "team_id", "kind", "player_name", "other_player_name", "detail")
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="live-feed")


def _fetch(method: str, match_id: str):
    """One feed request that gives up after ``DEADLINE`` seconds (raising TimeoutError)."""
    from .pl_stats_client import PLStatsClient

    client = PLStatsClient(timeout=5, delay=0, retries=1)
    return _pool.submit(getattr(client, method), match_id).result(timeout=DEADLINE)


def live_state(match_id: str) -> dict | None:
    """The feed's period, clock and score for one match, cached for a minute (a finished one for an hour)."""
    key = f"match-live:{match_id}"
    cached = cache.get(key)
    if cached is not None:
        return cached or None
    try:
        row = _fetch("get_match", match_id)
    except Exception as exc:  # the feed being down must not take the page with it
        logger.warning("Live score for match %s unavailable: %s", match_id, exc)
        row = {}
    home, away = row.get("homeTeam") or {}, row.get("awayTeam") or {}
    period = row.get("period") or ""
    state = {}
    if period not in NOT_STARTED and home.get("score") is not None and away.get("score") is not None:
        state = {"period": period, "clock": str(row.get("clock") or ""), "score": [home["score"], away["score"]]}
    cache.set(key, state, LIVE_TTL * 60 if period == "FullTime" else LIVE_TTL)
    return state or None


def _lineup_rows(lineups: dict, events: dict | None, home_id: str, away_id: str) -> list[dict]:
    """The feed's squads in the shape stored line-ups have (match_details.parse_lineups).

    A starter is a player in the feed's formation rows. When the feed names the
    players but gives no formation, the eleven it does not call "Substitute" start;
    if that is not exactly eleven, nobody is marked a starter rather than guess.
    """
    from .match_details import parse_lineups

    rows = parse_lineups(lineups or {}, {}, SimpleNamespace(home_team_id=home_id, away_team_id=away_id), events)
    for team_id in (home_id, away_id):
        squad = [r for r in rows if r["team_id"] == team_id]
        named = [r for r in squad if r["position"] and r["position"] != "Substitute"]
        if squad and not any(r["starter"] for r in squad) and len(named) == 11:
            for r in named:
                r["starter"] = True
    return rows


def _formations(lineups: dict, home_id: str, away_id: str) -> dict[str, str]:
    out = {}
    for side, team_id in (("home", home_id), ("away", away_id)):
        formation = (((lineups or {}).get(f"{side}_team") or {}).get("formation") or {}).get("formation")
        if formation:
            out[team_id] = str(formation)
    return out


def _sheets(match_id: str, fresh: dict | None) -> dict:
    """The line-ups answer to show: ``fresh`` when it names players, else the last answer that did.

    One failed or empty request must not blank team sheets that were already
    showing, so the last good answer (a few kilobytes) is kept for six hours.
    """
    key = f"match-lineups-good:{match_id}"
    if not isinstance(fresh, dict):
        fresh = {}
    # A side can be missing or null in the feed; that is "no players", not an error.
    if any(isinstance(fresh.get(side), dict) and fresh[side].get("players") for side in ("home_team", "away_team")):
        cache.set(key, fresh, GOOD_TTL)
        return fresh
    return cache.get(key) or fresh or {}


def prematch_lineups(match_id: str, home_id: str, away_id: str) -> dict:
    """Team sheets before kick-off: ``{"lineups": [...], "formations": {team id: "4-3-3"}}``.

    One request, cached for three minutes. The feed answers with empty squads
    until the clubs name their teams, and that (or the feed being down) gives
    empty line-ups here: nothing is shown until there are players to show. Once
    it has named players, a later failed request keeps showing them.
    """
    key = f"match-prematch-lineups:{match_id}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    try:
        lineups, ttl = _fetch("get_match_lineups", match_id), PREMATCH_TTL
    except Exception as exc:  # the feed being down must not take the page with it
        logger.warning("Pre-match lineups for match %s unavailable: %s", match_id, exc)
        lineups, ttl = None, LIVE_TTL
    try:
        lineups = _sheets(match_id, lineups)
        out = {"lineups": _lineup_rows(lineups, None, home_id, away_id), "formations": _formations(lineups, home_id, away_id)}
    except Exception:  # a feed shape we have not seen must not take the match page down
        logger.exception("Pre-match lineups for match %s could not be read", match_id)
        out, ttl = {"lineups": [], "formations": {}}, LIVE_TTL
    cache.set(key, out, ttl)
    return out


def live_detail(match_id: str, finished: bool = False, home_id: str = "", away_id: str = "") -> dict:
    """Goals so far (scorers named from the live lineups), each side's team stats and formation,
    and, when the two club ids are given, the line-ups and the cards and substitutions so far.

    ``{"goals": [...], "teams": {"home": {"formation", "stats"}, "away": {...}}, "lineups": [...],
    "events": [...]}``. Three requests, each on its own: a missing one leaves its part empty
    rather than losing the rest.
    """
    key = f"match-live-detail:{match_id}:v2"
    cached = cache.get(key)
    if cached is not None:
        return cached

    def get(method: str):
        try:
            return _fetch(method, match_id)
        except Exception as exc:
            logger.warning("Live %s for match %s unavailable: %s", method, match_id, exc)
            return None

    events, sheets, stats = get("get_match_events"), get("get_match_lineups"), get("get_match_stats") or []
    lineups = _sheets(match_id, sheets)
    names = {}
    for side in ("home_team", "away_team"):
        for p in (lineups.get(side) or {}).get("players") or []:
            names[str(p.get("id"))] = p.get("knownName") or f"{p.get('firstName', '')} {p.get('lastName', '')}".strip()
    goals = [{"minute": g["minute"], "period": 1 if g["period"] == "FirstHalf" else 2, "team": g["team_id"],
              "scorer": (names.get(g["player_id"]) or "Unknown") + (" (own goal)" if g["goal_type"] == "Own" else ""),
              "assist": names.get(g["assist_player_id"]) if g["assist_player_id"] else None, "type": g["goal_type"],
              "home": g["home_after"], "away": g["away_after"]} for g in goals_from_events(events or {})]
    teams = {}
    for entry in stats:
        side = str(entry.get("side", "")).lower()
        if side in ("home", "away"):
            formation = ((lineups.get(f"{side}_team") or {}).get("formation") or {}).get("formation", "")
            teams[side] = {"formation": formation, "stats": entry.get("stats") or {}}
    detail = {"goals": goals, "teams": teams, "lineups": [], "events": [], "formations": {}}
    if home_id and away_id:
        from .match_details import parse_events_feed

        ids = SimpleNamespace(home_team_id=home_id, away_team_id=away_id)
        try:
            detail["lineups"] = _lineup_rows(lineups, events, home_id, away_id)
            detail["formations"] = _formations(lineups, home_id, away_id)
            # A card or substitution is only shown with a name: without the line-ups there are none to give.
            detail["events"] = [{k: e.get(k, "") for k in EVENT_KEYS} for e in parse_events_feed(events or {}, ids, names) if e["player_name"]]
        except Exception:  # a feed shape we have not seen must not take the score and goals down with it
            logger.exception("Live lineups for match %s could not be read", match_id)
            detail.update(lineups=[], formations={}, events=[])
            complete_shapes = False
        else:
            complete_shapes = True
    # A failed events or line-ups request must not be cached as "nothing happened" for long.
    # (A feed that answers with empty squads has answered: that is kept like any other.)
    complete = events is not None and sheets is not None and (not (home_id and away_id) or complete_shapes)
    cache.set(key, detail, LIVE_TTL * 60 if finished and complete else LIVE_TTL)
    return detail


def live_fpl_points(gameweek: int, home_code: str, away_code: str) -> list[dict]:
    """FPL points so far for one league match, from FPL's live gameweek scores.

    Stands in until the nightly sync stores the gameweek. Bonus points only
    appear once FPL confirms them. The gameweek's scores are cached for a minute,
    reduced to points per fixture so the whole response is never kept.
    """
    from ..models import Athlete, Fixture

    fixture_id = Fixture.objects.filter(event=gameweek, team_h__code=int(home_code), team_a__code=int(away_code)) \
        .values_list("id", flat=True).first()
    if fixture_id is None:
        return []
    key = f"fpl-live:{gameweek}"
    by_fixture = cache.get(key)
    if by_fixture is None:
        from .fpl_client import FPLClient

        try:
            data = _pool.submit(FPLClient(timeout=5).get_event_live, gameweek).result(timeout=DEADLINE)
        except Exception as exc:  # FPL being down must not take the page with it
            logger.warning("FPL live points for gameweek %s unavailable: %s", gameweek, exc)
            data = {}
        by_fixture = {}
        for element in data.get("elements") or []:
            for part in element.get("explain") or []:
                stats = part.get("stats") or []
                minutes = next((s["value"] for s in stats if s.get("identifier") == "minutes"), 0)
                if minutes:
                    by_fixture.setdefault(part["fixture"], {})[element["id"]] = sum(s.get("points", 0) for s in stats)
        cache.set(key, by_fixture, LIVE_TTL if data else 15)
    points = by_fixture.get(fixture_id) or {}
    return [{"id": str(code), "fplId": pid, "name": name, "team": str(team), "fpl": points[pid]}
            for pid, code, name, team in Athlete.objects.filter(id__in=points).values_list("id", "code", "web_name", "team_code")]
