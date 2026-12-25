"""What the Match page can say about the two squads before kick-off.

Team news: the players FPL flags as injured, doubtful, suspended or not in the
squad, with FPL's own news text and chance of playing. Likely XI: an estimate,
the eleven who started most often in the club's last five league games, leaving
out players FPL flags as unavailable. Neither is a confirmed team sheet.

Both are built with the match payload and cached with it (match_page.py): one
query for the two squads, one per club for its recent games, one for line-ups.
"""
from __future__ import annotations

from datetime import timedelta

from django.db.models import Q
from django.utils import timezone

from ..models import Athlete, MatchLineupPlayer, PlMatch

# FPL's flags describe today, so they are only shown for games in the near future.
WINDOW = timedelta(days=14)
GAMES = 5       # league games an estimate looks back over
MIN_GAMES = 3   # fewer than this (new season) and no estimate is made
POSITIONS = {1: "GK", 2: "DEF", 3: "MID", 4: "FWD"}
# Fewest and most players a line can hold in the estimate (FPL's own formation limits).
SHAPE = {1: (1, 1), 2: (3, 5), 3: (2, 5), 4: (1, 3)}


def _unavailable(status: str | None, chance: int | None) -> bool:
    """Out, suspended, not in the squad or gone: the same reading as the site's availability chips."""
    if not status or status == "a":  # FPL says available: no flag, as in availability.ts
        return False
    return status in ("i", "s", "n", "u") or chance == 0


def _squads(codes: list[str]) -> dict[str, list[dict]]:
    """Each club's current FPL squad by club code; a club outside FPL has no entry."""
    squads: dict[str, list[dict]] = {}
    rows = Athlete.objects.filter(team__code__in=[int(c) for c in codes if c.isdigit()], removed=False,
                                  element_type__in=POSITIONS).values(  # players only, not FPL's managers
        "id", "code", "web_name", "element_type", "status", "news", "news_added", "chance_of_playing_next_round", "team__code")
    for a in rows:
        squads.setdefault(str(a["team__code"]), []).append(a)
    return squads


def _team_news(squad: list[dict]) -> dict:
    # "u" is a player who has left or gone on loan: not team news (as on the Players list).
    flagged = [a for a in squad if a["status"] and a["status"] not in ("a", "u")]
    flagged.sort(key=lambda a: (not _unavailable(a["status"], a["chance_of_playing_next_round"]),
                                a["chance_of_playing_next_round"] if a["chance_of_playing_next_round"] is not None else 101,
                                a["web_name"]))
    added = [a["news_added"] for a in flagged if a["news_added"]]
    return {
        "players": [{"fplId": a["id"], "name": a["web_name"], "position": POSITIONS.get(a["element_type"], ""),
                     "status": a["status"], "chance": a["chance_of_playing_next_round"], "news": a["news"] or "",
                     "newsAdded": a["news_added"].isoformat() if a["news_added"] else None} for a in flagged],
        "updated": max(added).isoformat() if added else None,
    }


def _likely_xi(club: str, match: PlMatch, squad: list[dict]) -> dict | None:
    """The eleven who started most in the club's last league games this season, or None when that says too little."""
    games = list(PlMatch.objects.filter(Q(home_team_id=club) | Q(away_team_id=club), season=match.season,
                                        competition_id=PlMatch.PREMIER_LEAGUE, home_score__isnull=False,
                                        details_synced=True, kickoff__lt=match.kickoff)
                 .order_by("-kickoff").values_list("id", flat=True)[:GAMES])
    if len(games) < MIN_GAMES:
        return None
    starts: dict[str, int] = {}
    for player_id in MatchLineupPlayer.objects.filter(match_id__in=games, team_id=club, starter=True).values_list("player_id", flat=True):
        starts[player_id] = starts.get(player_id, 0) + 1
    # Only players still in the club's FPL squad and not flagged unavailable.
    pool = [a for a in squad if starts.get(str(a["code"])) and a["element_type"] in POSITIONS
            and not _unavailable(a["status"], a["chance_of_playing_next_round"])]
    pool.sort(key=lambda a: (-starts[str(a["code"])], a["web_name"]))
    # One keeper, then each line's minimum from its most regular starters, then the
    # most regular of the rest up to each line's maximum: never a team without a forward.
    eleven = [a for line, (low, _) in SHAPE.items() for a in [x for x in pool if x["element_type"] == line][:low]]
    if len(eleven) < sum(low for low, _ in SHAPE.values()):
        return None
    for a in pool:
        if len(eleven) == 11:
            break
        if a not in eleven and sum(1 for x in eleven if x["element_type"] == a["element_type"]) < SHAPE[a["element_type"]][1]:
            eleven.append(a)
    if len(eleven) < 11:
        return None
    eleven.sort(key=lambda a: (a["element_type"], -starts[str(a["code"])], a["web_name"]))
    return {
        "games": len(games),
        "players": [{"fplId": a["id"], "name": a["web_name"], "position": POSITIONS[a["element_type"]],
                     "starts": starts[str(a["code"])],
                     # Doubtful players stay in, marked with FPL's flag.
                     "status": a["status"] if a["status"] == "d" else None,
                     "chance": a["chance_of_playing_next_round"] if a["status"] == "d" else None} for a in eleven],
    }


def build(match: PlMatch) -> dict:
    """``teamNews`` and ``likelyXI`` for an upcoming match; each None when it doesn't apply.

    Per side, None means the club is not in FPL (team news) or there is too
    little to go on (Likely XI: fewer than three league games this season, or
    fewer than eleven available regular starters).
    """
    out = {"teamNews": None, "likelyXI": None}
    # Kick-off still to come (so never a played match) and close enough for today's flags to matter.
    if match.kickoff is None or not timezone.now() <= match.kickoff <= timezone.now() + WINDOW:
        return out
    sides = (("home", match.home_team_id), ("away", match.away_team_id))
    squads = _squads([club for _, club in sides])
    if not squads:
        return out
    out["teamNews"] = {side: _team_news(squads[club]) if club in squads else None for side, club in sides}
    if match.competition_id == PlMatch.PREMIER_LEAGUE:
        xi = {side: _likely_xi(club, match, squads[club]) if club in squads else None for side, club in sides}
        out["likelyXI"] = xi if any(xi.values()) else None
    return out
