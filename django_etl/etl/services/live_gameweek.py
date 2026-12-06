"""The gameweek as it is played: a manager's live points and a live mini-league.

FPL's event live feed gives each player's points so far. On top of it this adds
what FPL only settles at the end of the gameweek:

- provisional bonus, worked out from the bonus points system (BPS) for any game
  whose bonus FPL hasn't published yet;
- automatic substitutions, by FPL's rules: a starter who didn't play once all
  his club's games are over is replaced by the first bench player who played and
  keeps a valid formation (the keeper only by the keeper). A bench player whose
  game is still to come may yet play, so FPL waits for him and so do we;
- the vice-captain taking the armband when the captain didn't play.

Everything here is FPL's own numbers and rules; nothing is predicted.

Picks for the current gameweek are fixed once its deadline passes, so they are
cached for hours; the live feed is cached for a minute while games are on.
Only HTTP runs in the thread pool; the database is read in the request thread.
"""
from __future__ import annotations

import logging
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

import requests
from django.core.cache import cache
from django.utils import timezone

from ..models import Athlete, Team
from .fpl_client import FPLClient
from .planner import CHIPS, POSITIONS, ManagerNotFound, _gameweeks

logger = logging.getLogger(__name__)

BONUS_FROM_MINUTE = 20
LIVE_TTL = 60            # seconds, while any game is unfinished
SETTLED_TTL = 10 * 60    # once every game is over
PICKS_TTL = 6 * 60 * 60  # picks can't change after the deadline
LEAGUE_SIZE = 50         # one page of FPL's standings
LEAGUE_DEADLINE = 8      # seconds to fetch every manager's picks; the server has two request threads.
                         # Teams not back by then are listed as missing and asked for again on the next refresh.
MIN_IN_XI = {1: 1, 2: 3, 3: 2, 4: 1}
# One cold league build at a time per server process: it has two request threads, and the
# other must stay free for everyone else. A second cold build shows what's cached and fills
# in the rest on its next refresh.
_cold_builds = threading.BoundedSemaphore(1)
EMPTY = {"points": 0, "minutes": 0, "bonus": 0, "provisional": 0, "status": "blank"}

class NoGameweek(Exception):
    """No gameweek deadline has passed yet this season."""




# ------------------------------------------------------------------ pure rules

def bonus_from_bps(rows: list[dict]) -> dict[int, int]:
    """FPL's bonus from one game's BPS: 3, 2 and 1 by rank, ties sharing.

    A tie for first gives 3, 3 then 1; a tie for second 3, 2, 2; a tie for
    third 3, 2, 1, 1. That is: rank = 1 + players with strictly more BPS.
    """
    out = {}
    for r in rows:
        rank = 1 + sum(1 for o in rows if o["value"] > r["value"])
        if rank <= 3:
            out[r["element"]] = 4 - rank
    return out


def _stat(fixture: dict, identifier: str) -> dict:
    return next((s for s in fixture.get("stats") or [] if s.get("identifier") == identifier), {}) or {}


def fixture_rows(raw: list[dict]) -> list[dict]:
    """FPL fixtures for one gameweek, with provisional bonus for any started game
    whose bonus FPL hasn't published (published bonus is already in the points)."""
    rows = []
    for f in raw:
        official = _stat(f, "bonus")
        bps = _stat(f, "bps")
        has_official = bool((official.get("h") or []) + (official.get("a") or []))
        # Like FPL's own app, provisional bonus only from 20 minutes in: before then most of the
        # side shares the same BPS and would all "earn" 3.
        settled_enough = f.get("finished_provisional") or f.get("finished") or (f.get("minutes") or 0) >= BONUS_FROM_MINUTE
        provisional = {} if has_official or not f.get("started") or not settled_enough else bonus_from_bps((bps.get("h") or []) + (bps.get("a") or []))
        rows.append({
            "official": {r["element"]: r["value"] for r in (official.get("h") or []) + (official.get("a") or [])},
            "id": f["id"], "h": f.get("team_h"), "a": f.get("team_a"),
            "hs": f.get("team_h_score"), "as": f.get("team_a_score"),
            "started": bool(f.get("started")),
            "done": bool(f.get("finished") or f.get("finished_provisional")),
            "confirmed": bool(f.get("finished")),  # FPL has settled its bonus
            "minutes": f.get("minutes") or 0, "kickoff": f.get("kickoff_time"),
            "bonus": provisional,
        })
    return rows


def player_states(elements: list[dict], fixtures: list[dict], team_of: dict[int, int]) -> dict[int, dict]:
    """Each player's live points (with provisional bonus) and where his games stand:
    done, playing, to_play, or blank (no game this gameweek)."""
    by_team = defaultdict(list)
    for f in fixtures:
        by_team[f["h"]].append(f)
        by_team[f["a"]].append(f)
    by_id = {f["id"]: f for f in fixtures}
    out = {}
    for e in elements:
        pid, s = e["id"], e.get("stats") or {}
        # The live feed lists his games; his club's fill in any it doesn't yet (a double's second game).
        explain = {x.get("fixture"): x for x in e.get("explain") or []}
        games = {f["id"]: f for f in by_team.get(team_of.get(pid), [])}
        games.update({fid: by_id[fid] for fid in explain if fid in by_id})
        games = list(games.values())
        # Bonus the live feed hasn't counted for him yet: FPL's confirmed figure if the fixtures
        # feed has it (the two feeds update separately), otherwise the provisional one from BPS.
        settled = lambda f: any(st.get("identifier") == "bonus" and st.get("points") for st in (explain.get(f["id"]) or {}).get("stats") or [])
        provisional = sum((f.get("official") or {}).get(pid) or f["bonus"].get(pid, 0) for f in games if not settled(f))
        if not games:
            # No game known: a blank, unless we don't know his club (a new signing) and games remain.
            status = "blank" if team_of.get(pid) or all(f["done"] for f in fixtures) else "to_play"
        elif all(f["done"] for f in games):
            status = "done"
        elif any(f["started"] and not f["done"] for f in games):
            status = "playing"
        else:
            status = "to_play"
        out[pid] = {"points": (s.get("total_points") or 0) + provisional, "minutes": s.get("minutes") or 0,
                    "bonus": (s.get("bonus") or 0) + provisional, "provisional": provisional, "status": status,
                    "fixtures": [f["id"] for f in games]}
    return out


def _valid(xi: list[int], positions: dict[int, int]) -> bool:
    n = Counter(positions.get(p) for p in xi)
    return n[1] == 1 and all(n[pos] >= least for pos, least in MIN_IN_XI.items())


def score_team(picks: list[dict], chip: str | None, states: dict[int, dict], positions: dict[int, int], hits: int = 0) -> dict:
    """A squad's live gameweek score by FPL's rules (see the module notes)."""
    picks = sorted(picks, key=lambda p: p["position"])
    st = lambda pid: states.get(pid, EMPTY)
    out = lambda pid: st(pid)["minutes"] == 0 and st(pid)["status"] in ("done", "blank")
    played = lambda pid: st(pid)["minutes"] > 0
    xi = [p["element"] for p in picks if p["position"] <= 11]
    bench = [p["element"] for p in picks if p["position"] > 11]
    mult = {p["element"]: p["multiplier"] for p in picks}
    captain = next((p["element"] for p in picks if p.get("is_captain")), None)
    vice = next((p["element"] for p in picks if p.get("is_vice_captain")), None)
    subs, waiting = [], []

    if chip == "bboost":
        counting = set(xi) | set(bench)
    else:
        used: set[int] = set()  # bench players already on, or being waited for
        for pid in list(xi):
            if not out(pid):
                continue
            keeper = positions.get(pid) == 1
            for b in (bench[:1] if keeper else bench[1:]):
                if b in used or (positions.get(b) == 1) != keeper:
                    continue
                swapped = [b if x == pid else x for x in xi]
                if not _valid(swapped, positions):
                    continue
                if played(b):
                    xi, mult[b] = swapped, 1
                    used.add(b)
                    subs.append({"out": pid, "in": b})
                    break
                if not out(b):  # his game is still to come: FPL waits for him
                    waiting.append({"out": pid, "in": b})
                    used.add(b)
                    break
        counting = set(xi)
    if captain and out(captain) and vice in counting and not out(vice):
        mult[vice], mult[captain] = (3 if chip == "3xc" else 2), 1
    for p in picks:
        if p["element"] not in counting:
            mult[p["element"]] = 0

    subbed_in = {s["in"] for s in subs}
    subbed_out = {s["out"] for s in subs}
    players = []
    for p in picks:
        pid, s = p["element"], st(p["element"])
        m = mult[pid] if pid in counting else 0
        players.append({"id": pid, "slot": p["position"], "multiplier": m, "points": s["points"], "counted": s["points"] * m,
                        "minutes": s["minutes"], "bonus": s["bonus"], "provisional": s["provisional"], "status": s["status"],
                        "captain": pid == captain, "vice": pid == vice, "subIn": pid in subbed_in, "subOut": pid in subbed_out})
    left = sum(1 for p in players if p["multiplier"] and p["status"] in ("playing", "to_play"))
    left += len(waiting)
    total = sum(p["counted"] for p in players)
    return {
        "points": total - hits, "gross": total, "hits": hits, "chip": chip,
        "benchPoints": 0 if chip == "bboost" else sum(p["points"] for p in players if p["slot"] > 11 and not p["multiplier"]),
        "playersLeft": left, "players": players, "subs": subs, "waiting": waiting, "captain": captain,
        "captainPlayed": bool(captain) and not out(captain),
    }


# ------------------------------------------------------------------ FPL reads

def current_gameweek() -> int | None:
    """The latest gameweek whose deadline has passed."""
    next_gw, _ = _gameweeks()
    return next_gw - 1 if next_gw > 1 else None


def live_snapshot(gw: int, client: FPLClient | None = None) -> dict:
    key = f"live:gw:{gw}:v2"
    cached = cache.get(key)
    if cached is not None:
        return cached
    # One request rebuilds it; others in that moment get the last copy rather than all downloading
    # the feed (with no copy yet, they build too: there is nothing else to show).
    lock = f"{key}:building"
    mine = cache.add(lock, 1, 20)
    if not mine:
        stale = cache.get(f"{key}:stale")
        if stale is not None:
            return stale
    try:
        if client is None:
            with FPLClient(timeout=8) as own:
                snap = _build_snapshot(gw, own)
        else:
            snap = _build_snapshot(gw, client)
    except (requests.RequestException, ValueError):  # FPL slow, down or mid-update; our bugs still raise
        stale = cache.get(f"{key}:stale")  # the last copy beats an error
        if stale is None:
            raise
        logger.warning("live snapshot %s: FPL failed, serving the last copy", gw, exc_info=True)
        cache.set(key, stale, LIVE_TTL)  # and don't ask FPL again for a minute
        return stale
    finally:
        if mine:
            cache.delete(lock)
    cache.set(key, snap, SETTLED_TTL if snap["over"] else LIVE_TTL)
    cache.set(f"{key}:stale", snap, 6 * 60 * 60)
    return snap


def _build_snapshot(gw: int, client: FPLClient) -> dict:
    fixtures = fixture_rows(client.get_fixtures(gw))
    live = client.get_event_live(gw)
    team_of = dict(Athlete.objects.values_list("id", "team_id"))
    states = player_states(live.get("elements", []), fixtures, team_of)
    return {"gameweek": gw, "fixtures": fixtures, "states": states, "at": timezone.now().isoformat(),
            # Over once FPL has confirmed every game's bonus and the live feed has caught up with it.
            # (an empty fixture list is more likely FPL mid-update than a gameweek with no games)
            "over": bool(fixtures) and all(f.get("confirmed") for f in fixtures) and not any(st["provisional"] for st in states.values())}


def _undo_fpl_subs(raw: dict) -> list[dict]:
    """The picks as made at the deadline. Once FPL applies its own auto-subs at the end of the
    gameweek it swaps the players in its picks; swap them back so our rules show the subs."""
    picks = [dict(p) for p in raw.get("picks", [])]
    subs = raw.get("automatic_subs") or []
    if not subs:
        return picks
    chip = raw.get("active_chip")
    by = {p["element"]: p for p in picks}
    for s in reversed(subs):
        a, b = by.get(s.get("element_in")), by.get(s.get("element_out"))
        if a and b:
            a["position"], b["position"] = b["position"], a["position"]
    for p in picks:
        if chip != "bboost":
            p["multiplier"] = 0 if p["position"] > 11 else 1
        if p.get("is_captain"):
            p["multiplier"] = 3 if chip == "3xc" else 2
        elif p["multiplier"] > 1:
            p["multiplier"] = 1
    return picks


def _slim_picks(raw: dict) -> dict:
    eh = raw.get("entry_history") or {}
    return {
        "chip": raw.get("active_chip"), "hits": eh.get("event_transfers_cost") or 0,
        # FPL's season total already has this gameweek's hit taken off; its gameweek points don't.
        "before": (eh.get("total_points") or 0) - (eh.get("points") or 0) + (eh.get("event_transfers_cost") or 0),
        "picks": [{k: p.get(k) for k in ("element", "position", "multiplier", "is_captain", "is_vice_captain", "element_type")} for p in _undo_fpl_subs(raw)],
    }


def _fetch_picks(entry: int, gw: int) -> dict:
    """FPL's picks over HTTP only (safe in a worker thread: no cache, no database)."""
    try:
        with FPLClient(timeout=6) as client:
            return _slim_picks(client.get_manager_picks(entry, gw))
    except requests.HTTPError as exc:
        if exc.response is not None and exc.response.status_code == 404:
            raise ManagerNotFound(str(exc)) from exc
        raise


def _fetch_points_before(entry: int, start: int) -> int:
    """Season points before a league's first gameweek (a league can start scoring late)."""
    with FPLClient(timeout=6) as client:
        history = client.get_manager_history(entry).get("current", [])
    return next((h.get("total_points") or 0 for h in history if h.get("event") == start - 1), 0)


def manager_picks(entry: int, gw: int, client: FPLClient | None = None) -> dict:
    """The manager's picks, chip, hits and points before this gameweek (all fixed after the deadline)."""
    key = f"live:picks:{entry}:{gw}:v3"
    cached = cache.get(key)
    if cached is not None:
        return cached
    if client is None:
        slim = _fetch_picks(entry, gw)
        cache.set(key, slim, PICKS_TTL)
        return slim
    try:
        raw = client.get_manager_picks(entry, gw)
    except requests.HTTPError as exc:
        if exc.response is not None and exc.response.status_code == 404:
            raise ManagerNotFound(str(exc)) from exc
        raise
    slim = _slim_picks(raw)
    cache.set(key, slim, PICKS_TTL)
    return slim


class LeagueNotStarted(Exception):
    """The league starts scoring in a later gameweek."""

    def __init__(self, start: int):
        super().__init__(start)
        self.start = start


class NotInLeague(Exception):
    """The manager isn't in that league, so we won't fetch it for him."""


def _states_for(snap: dict, ids) -> dict[int, dict]:
    """The snapshot's player states, plus any picked player the live feed left out, worked out
    from his club's games (so he isn't taken for a blank and subbed off)."""
    missing = set(ids) - set(snap["states"])
    if not missing:
        return snap["states"]
    team_of = dict(Athlete.objects.filter(id__in=missing).values_list("id", "team_id"))
    extra = player_states([{"id": pid, "stats": {}} for pid in missing], snap["fixtures"], team_of)
    return {**snap["states"], **extra}


def _manager_info(entry: int, fresh: bool = False) -> dict:
    """The manager's team name and the classic leagues he's in."""
    key = f"live:entry:{entry}:v1"
    info = None if fresh else cache.get(key)
    if info is None:
        try:
            with FPLClient(timeout=4) as client:
                raw = client.get_manager_info(entry)
        except requests.HTTPError as exc:
            if exc.response is not None and exc.response.status_code == 404:
                raise ManagerNotFound(str(exc)) from exc
            raise
        # Invitational leagues only: the public ones (overall, country, club) are vast and anyone's.
        info = {"name": raw.get("name") or "", "leagues": [l["id"] for l in (raw.get("leagues") or {}).get("classic", []) if l.get("league_type") == "x"]}
        cache.set(key, info, 60 * 60)
    return info


def _manager_name(entry: int) -> str:
    return _manager_info(entry)["name"]


def _players(ids) -> dict[int, dict]:
    return {a.id: {"name": a.web_name, "team": str(a.team.code) if a.team else "", "teamShort": a.team.short_name if a.team else "",
                   "position": POSITIONS.get(a.element_type, "")}
            for a in Athlete.objects.filter(id__in=set(ids)).select_related("team")}


def _positions(picks: list[dict]) -> dict[int, int]:
    """Each pick's position, as FPL gives it with the picks (so a player not yet in our database still has one)."""
    known = {p["element"]: p["element_type"] for p in picks if p.get("element_type")}
    missing = {p["element"] for p in picks} - set(known)
    if missing:
        known.update(Athlete.objects.filter(id__in=missing).values_list("id", "element_type"))
    return known


def _fixtures_out(snap: dict) -> list[dict]:
    teams = {t.id: (t.short_name, str(t.code)) for t in Team.objects.all()}
    out = []
    for f in sorted(snap["fixtures"], key=lambda f: f["kickoff"] or ""):
        h, a = teams.get(f["h"], ("", "")), teams.get(f["a"], ("", ""))
        state = "done" if f["done"] else "playing" if f["started"] else "to_play"
        out.append({"id": f["id"], "home": h[0], "away": a[0], "homeCode": h[1], "awayCode": a[1],
                    "homeScore": f["hs"], "awayScore": f["as"], "state": state, "minutes": f["minutes"], "kickoff": f["kickoff"]})
    return out


def _games_of(snap: dict, states: dict, ids) -> dict[int, list[dict]]:
    """Each player's games this gameweek (the same ones his score uses), from his club's side."""
    team_of = dict(Athlete.objects.filter(id__in=set(ids)).values_list("id", "team_id"))
    shorts = dict(Team.objects.values_list("id", "short_name"))
    by_id = {f["id"]: f for f in snap["fixtures"]}
    out = {}
    for pid in ids:
        tid = team_of.get(pid)
        games = []
        for fid in states.get(pid, {}).get("fixtures", []):
            f = by_id.get(fid)
            if not f:
                continue
            home = f["h"] == tid if tid in (f["h"], f["a"]) else True  # club unknown: list it from the home side
            games.append({"opp": shorts.get(f["a"] if home else f["h"], ""), "home": home,
                          "state": "done" if f["done"] else "playing" if f["started"] else "to_play",
                          "kickoff": f["kickoff"], "minutes": f["minutes"],
                          "score": None if not f["started"] else [f["hs"], f["as"]] if home else [f["as"], f["hs"]]})
        out[pid] = games
    return out


def _gameweek_head(gw: int, snap: dict) -> dict:
    fx = snap["fixtures"]
    return {"id": gw, "over": snap["over"], "updatedAt": snap["at"],
            "games": {"done": sum(f["done"] for f in fx), "playing": sum(f["started"] and not f["done"] for f in fx),
                      "toPlay": sum(not f["started"] for f in fx)}}


# ------------------------------------------------------------------ payloads

def manager_live(manager_id: int) -> dict:
    gw = current_gameweek()
    if gw is None:
        raise NoGameweek()
    picks = manager_picks(manager_id, gw)
    try:
        name = _manager_name(manager_id)
    except ManagerNotFound:
        raise
    except Exception:  # the team name is a nicety; don't lose the points over it
        logger.info("live: team name for %s unavailable", manager_id)
        name = ""
    snap = live_snapshot(gw)
    ids = [p["element"] for p in picks["picks"]]
    states = _states_for(snap, ids)
    scored = score_team(picks["picks"], picks["chip"], states, _positions(picks["picks"]), picks["hits"])
    info = _players(ids)
    games = _games_of(snap, states, ids)
    picked_as = {p["element"]: POSITIONS.get(p.get("element_type"), "MID") for p in picks["picks"]}
    for p in scored["players"]:
        # A player not yet in our database still goes in his row on the pitch.
        p.update(info.get(p["id"], {"name": "New signing", "team": "", "teamShort": "", "position": picked_as.get(p["id"], "MID")}))
        p["games"] = games.get(p["id"], [])
    return {
        "gameweek": _gameweek_head(gw, snap), "manager": {"id": manager_id, "team": name},
        **scored, "chipName": CHIPS.get(scored["chip"] or "", None),
        "total": picks["before"] + scored["points"], "before": picks["before"],
        "fixtures": _fixtures_out(snap),
    }


def _standings(league_id: int) -> dict:
    key = f"live:standings:{league_id}:v2"
    cached = cache.get(key)
    if cached is None:
        with FPLClient(timeout=4) as client:
            raw = client.get_league_standings(str(league_id))
        cached = {"name": (raw.get("league") or {}).get("name", ""),
                  "start": (raw.get("league") or {}).get("start_event") or 1,
                  "more": bool((raw.get("standings") or {}).get("has_next")),
                  "entries": [{"entry": e["entry"], "team": e.get("entry_name", "")}
                              for e in (raw.get("standings") or {}).get("results", [])[:LEAGUE_SIZE]]}
        # Members FPL hasn't scored in the league yet (gameweek 1, late joiners) are listed apart.
        seen = {e["entry"] for e in cached["entries"]}
        for e in (raw.get("new_entries") or {}).get("results", []):
            if len(cached["entries"]) >= LEAGUE_SIZE:
                break
            if e.get("entry") and e["entry"] not in seen:
                cached["entries"].append({"entry": e["entry"], "team": e.get("entry_name", "")})
                seen.add(e["entry"])
        cache.set(key, cached, 5 * 60)
    return cached


def _fan_out(jobs: dict, league_id: int) -> tuple[dict, set]:
    """Run FPL requests eight at a time for at most LEAGUE_DEADLINE seconds. A pool per request,
    so one cold league can't queue in front of another; what isn't back by then is dropped."""
    if not jobs:
        return {}, set()
    pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="live-gw")
    end = time.monotonic() + LEAGUE_DEADLINE
    futures = {k: pool.submit(fn, *args) for k, (fn, args) in jobs.items()}
    done, not_found = {}, set()
    try:
        for k, fut in futures.items():
            left = end - time.monotonic()
            try:
                if left <= 0 and not fut.done():
                    raise TimeoutError("past the league deadline")
                done[k] = fut.result(timeout=max(0.0, left))
            except ManagerNotFound:
                not_found.add(k)  # joined after this gameweek's deadline: no team to show
            except Exception as exc:  # one manager FPL won't give us doesn't sink the table
                logger.info("live league %s: %s failed: %s", league_id, k, exc)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    return done, not_found


def league_live(league_id: int, manager_id: int) -> dict:
    gw = current_gameweek()
    if gw is None:
        raise NoGameweek()
    # Only the requester's own leagues: each cold league costs FPL up to 51 requests.
    if league_id not in _manager_info(manager_id)["leagues"]:
        # Ask FPL again in case he joined it since we cached his leagues, at most once every two minutes.
        if not cache.add(f"live:entry-recheck:{manager_id}", 1, 120) or league_id not in _manager_info(manager_id, fresh=True)["leagues"]:
            raise NotInLeague()
    standings = _standings(league_id)
    snap = live_snapshot(gw)
    entries = standings["entries"]
    if not any(e["entry"] == manager_id for e in entries):
        entries = entries + [{"entry": manager_id, "team": _manager_name(manager_id), "outside": True}]

    # Each team's picks, and for a league that started scoring late, his points before it began.
    # Cache reads and writes stay in this thread; the pool only does HTTP.
    start = standings.get("start", 1)
    if start > gw:
        raise LeagueNotStarted(start)  # (and gameweek start - 1 must be over before we take its total)
    keys = {("picks", e["entry"]): f"live:picks:{e['entry']}:{gw}:v3" for e in entries}
    # Members FPL had no picks for (joined after the deadline) are remembered apart, so a passing
    # 404 here never blocks that manager's own live page.
    no_team_keys = {e["entry"]: f"live:noteam:{e['entry']}:{gw}:v1" for e in entries}
    flagged = cache.get_many(list(no_team_keys.values()))
    if start > 1:
        keys.update({("before", e["entry"]): f"live:before:{e['entry']}:{start}:v1" for e in entries})
    got = cache.get_many(list(keys.values()))
    # (a member whose picks have since been cached, say from his own live page, isn't "no team")
    known_no_team = {entry for entry, key in no_team_keys.items() if key in flagged and keys[("picks", entry)] not in got}
    jobs = {k: ((_fetch_picks, (k[1], gw)) if k[0] == "picks" else (_fetch_points_before, (k[1], start)))
            for k, key in keys.items() if key not in got and k[1] not in known_no_team}
    skipped = 0
    if jobs and _cold_builds.acquire(blocking=False):
        try:
            fresh, not_found = _fan_out(jobs, league_id)
        finally:
            _cold_builds.release()
    else:
        # Another cold league is being built: fetch only your own team now (one request);
        # the rest arrive on the next refresh.
        own = {k: v for k, v in jobs.items() if k[1] == manager_id}
        fresh, not_found = _fan_out(own, league_id)
        skipped = len({k[1] for k in jobs} - {manager_id})
    if not_found:
        # Short: a 404 just after the deadline can be FPL still processing it.
        cache.set_many({no_team_keys[k[1]]: 1 for k in not_found if k[0] == "picks"}, 10 * 60)
    not_found |= {("picks", entry) for entry in known_no_team}
    if fresh:
        cache.set_many({keys[k]: v for k, v in fresh.items() if k[0] == "picks"}, PICKS_TTL)
        # Points before a league began never change.
        cache.set_many({keys[k]: v for k, v in fresh.items() if k[0] == "before"}, 30 * 24 * 60 * 60)
    value = lambda k: fresh[k] if k in fresh else got.get(keys[k])
    loaded = []
    for e in entries:
        pk = value(("picks", e["entry"]))
        offset = value(("before", e["entry"])) if start > 1 else 0
        if pk is None or offset is None:
            continue
        loaded.append((e, {**pk, "before": pk["before"] - offset}))
    no_team = sum(1 for k in not_found if k[0] == "picks")
    if not any(e["entry"] == manager_id for e, _ in loaded) and ("picks", manager_id) not in not_found:
        no_team += 1  # your own team: reported on its own (youMissing), not as a rival
    missing = len(entries) - len(loaded) - no_team - skipped

    positions = _positions([p for _, pk in loaded for p in pk["picks"]])
    states = _states_for(snap, positions.keys() | {p["element"] for _, pk in loaded for p in pk["picks"]})
    rows = []
    for e, pk in loaded:
        s = score_team(pk["picks"], pk["chip"], states, positions, pk["hits"])
        mults = {p["id"]: p["multiplier"] for p in s["players"]}
        for w in s["waiting"]:  # for ownership, the likely replacement counts, not the starter who didn't play
            mults[w["in"]], mults[w["out"]] = 1, 0
        rows.append({"entry": e["entry"], "team": e["team"], "you": e["entry"] == manager_id, "outside": bool(e.get("outside")),
                     "gw": s["points"], "hits": s["hits"], "chip": CHIPS.get(s["chip"] or "", None), "left": s["playersLeft"],
                     "before": pk["before"], "total": pk["before"] + s["points"], "captain": s["captain"],
                     "captainPlayed": s["captainPlayed"], "_mults": mults})

    ranked = [r for r in rows if not r["outside"]]
    for key, field in (("before", "startRank"), ("total", "liveRank")):
        ordered = sorted(ranked, key=lambda r: -r[key])
        for r in ranked:
            r[field] = 1 + sum(1 for o in ordered if o[key] > r[key])

    # Effective ownership inside the league: everyone's multipliers after subs, as a percentage.
    n = len(ranked) or 1
    eo: dict[int, float] = defaultdict(float)
    for r in ranked:
        for pid, m in r["_mults"].items():
            eo[pid] += m
    you_loaded = any(r["you"] for r in rows)
    mine = next((r["_mults"] for r in rows if r["you"]), {})
    ids = set(eo) | set(mine) | {r["captain"] for r in rows if r["captain"]}
    info = _players(ids)
    swing = []
    for pid in ids if you_loaded else ():  # without your own team there's nothing to compare
        league_eo = eo.get(pid, 0) / n * 100
        yours = mine.get(pid, 0) * 100
        diff = yours - league_eo
        if abs(diff) < 10:
            continue
        st = states.get(pid, EMPTY)
        swing.append({"id": pid, **info.get(pid, {"name": "?", "team": "", "teamShort": "", "position": ""}),
                      "eo": round(league_eo), "yours": yours, "diff": round(diff), "points": st["points"], "status": st["status"]})
    for r in rows:
        cap = info.get(r["captain"]) if r["captain"] else None
        r["captainName"] = cap["name"] if cap else None
        del r["_mults"]
    rows.sort(key=lambda r: (r["outside"], r.get("liveRank") or 10**9))
    return {
        "league": {"id": league_id, "name": standings["name"], "more": standings["more"], "shown": len(standings["entries"]), "start": start},
        "gameweek": _gameweek_head(gw, snap), "rows": rows, "missing": missing, "pending": skipped, "youMissing": not you_loaded,
        # Players still to play first (they still decide the gameweek), then by how far you differ.
        "helping": sorted([s for s in swing if s["diff"] > 0], key=lambda s: (s["status"] in ("done", "blank"), -s["diff"]))[:8],
        "hurting": sorted([s for s in swing if s["diff"] < 0], key=lambda s: (s["status"] in ("done", "blank"), s["diff"]))[:8],
    }
