from __future__ import annotations

import logging
import math
import os
from collections import defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import urlparse

import requests

from django.conf import settings
from django.core.cache import cache
from django.db.models import Count, F, Max, OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.http import FileResponse, JsonResponse, HttpResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET

from .query_params import float_param, int_param, strict_int_param
from .models import Athlete, AthletePrediction, AthleteStat, Fixture, FixtureOdds, PriceSnapshot, RawEndpointSnapshot, Team, SofasportHeatmap
from .services.availability import LANDING_CACHE_KEY, availability_version
from .services.fixture_market import remove_vig
from .services import chart_lab, set_pieces
from .services.decision_dashboard import _live_next_gameweek, build_decision_dashboard
from .services.stats_explorer import build_payload as build_stats_explorer_payload
from .services.player_gameweeks import build_player_gameweeks
from .services.player_analysis import (
    build_player_analysis,
    load_latest_snapshot,
    player_catalogue,
    render_player_report_html,
)

from .rate_limit import (
    OPTIMISER_BUSY, acquire_optimiser, check_rate_limit, one_optimiser_at_a_time, rate_limit, too_many_requests,
)

logger = logging.getLogger(__name__)

# Per-visitor limits for the endpoints that call FPL or do heavy work on the
# request thread (see etl/rate_limit.py). All far above normal use of the site.
planner_limit = rate_limit("planner", 30, 60)  # planner, mini-leagues, Rate My Team: up to 21 FPL calls each
SYNC_CODES_PER_DAY = 20  # new sync codes per visitor per day; each is a database row of up to 64 KB

# The optimiser's budget, in tenths of £m: every FPL squad sits well inside this.
OPTIMISER_MIN_BUDGET, OPTIMISER_MAX_BUDGET = 500, 1500


def _server_error(view):
    """Log the exception being handled and answer without leaking its text."""
    logger.exception("%s failed", view)
    return JsonResponse({"error": "Something went wrong on our side. Please try again."}, status=500)

PLAYER_IMAGE_BASE = "https://resources.premierleague.com/premierleague25/photos/players/110x140/"

# Cache timeouts (in seconds)
CACHE_TIMEOUT_24H = 86400  # 24 hours - perfect for daily data refresh at 3 AM
CACHE_TIMEOUT_1H = 3600  # 1 hour for more dynamic data
CACHE_TIMEOUT_30M = 1800

# /api/players/: which answers are worth keeping in Redis (the default page and
# the whole list the Players page loads), and how long a search may be.
PLAYERS_CACHED_PAGE_SIZES = frozenset({50, 100, 1000})
PLAYERS_SEARCH_MAX_LENGTH = 60
RECENT_MATCHES_MAX = 20
PRICE_HISTORY_MAX_PLAYERS = 50  # the price page stops adding players at the same number
MAX_FPL_ENTRY_ID = 2_000_000_000


@dataclass
class PlayerMover:
    id: int
    first_name: str
    second_name: str
    team: str | None
    value: float
    now_cost: int | None
    total_points: int | None
    change_label: str
    image_url: str | None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class OptimizationCandidate:
    id: int
    web_name: str
    first_name: str
    second_name: str
    team_id: int | None
    team_short_name: str | None
    element_type: int
    now_cost: int
    predicted_points: float
    image_url: str | None


POSITION_LABELS = {
    1: "GKP",
    2: "DEF",
    3: "MID",
    4: "FWD",
}

POSITION_LIMITS = {
    1: 2,
    2: 5,
    3: 5,
    4: 3,
}

# Candidate-pool caps per position for the squad optimizer (see optimize_team).
# 2 GKP + 5 DEF + 5 MID + 3 FWD squad slots; caps leave ample room for
# transfers over a 5-gameweek horizon while keeping CBC's problem small.
OPTIMIZER_POOL_CAPS = {"GKP": 12, "DEF": 45, "MID": 55, "FWD": 30}

VALID_FORMATIONS = [
    (3, 4, 3),
    (3, 5, 2),
    (4, 4, 2),
    (4, 5, 1),
    (5, 3, 2),
    (5, 4, 1),
]


def _player_image(photo: str | None) -> str | None:
    if not photo:
        return None
    clean = photo.split(".")[0]
    return f"{PLAYER_IMAGE_BASE}{clean}.png"


def _price_change_predictor_cache_key(limit: int) -> str:
    return f"price_predictor:limit={limit}:v2"


def _price_predictor_history_cache_key(
    limit: int,
    top: int,
    metric: str,
    direction: str | None,
    player_ids_param: str,
    directions_param: str,
) -> str:
    player_key = player_ids_param or "auto"
    directions_key = directions_param or "auto"
    direction_key = direction or ""
    return (
        "price_predictor_history:"
        f"limit={limit}:top={top}:metric={metric}:direction={direction_key}:"
        f"player_ids={player_key}:directions={directions_key}:v1"
    )


def _build_price_change_predictor_payload(limit: int) -> dict[str, Any]:
    players = (
        Athlete.objects.select_related("team")
        .filter(removed=False)
        .values(
            "id",
            "first_name",
            "second_name",
            "web_name",
            "team__short_name",
            "now_cost",
            "transfers_in_event",
            "transfers_out_event",
            "selected_by_percent",
            "cost_change_event",
            "status",
            "photo",
        )
    )

    scored = []
    for player in players:
        transfers_in = player.get("transfers_in_event") or 0
        transfers_out = player.get("transfers_out_event") or 0
        delta = transfers_in - transfers_out
        total = max(1, transfers_in + transfers_out)
        signal = round((delta / total) * 100, 2)
        scored.append({
            "id": player["id"],
            "first_name": player["first_name"],
            "second_name": player["second_name"],
            "web_name": player["web_name"],
            "team": player["team__short_name"],
            "now_cost": player["now_cost"],
            "transfer_delta": delta,
            "signal": signal,
            "selected_by_percent": float(player["selected_by_percent"]) if player["selected_by_percent"] else None,
            "cost_change_event": player.get("cost_change_event"),
            "status": player.get("status"),
            "image_url": _player_image(player.get("photo")),
        })

    risers = sorted(scored, key=lambda p: p["transfer_delta"], reverse=True)[:limit]
    fallers = sorted(scored, key=lambda p: p["transfer_delta"])[:limit]

    # Price changes the FPL API has already applied. These are facts, unlike
    # the transfer-momentum signal above, and the UI labels them as such.
    official_risers = sorted(
        (p for p in scored if (p["cost_change_event"] or 0) > 0),
        key=lambda p: p["cost_change_event"],
        reverse=True,
    )
    official_fallers = sorted(
        (p for p in scored if (p["cost_change_event"] or 0) < 0),
        key=lambda p: p["cost_change_event"],
    )

    return {
        "risers": risers,
        "fallers": fallers,
        "official": {
            "risers": official_risers[:limit],
            "fallers": official_fallers[:limit],
            "riser_count": len(official_risers),
            "faller_count": len(official_fallers),
        },
        "limit": limit,
    }


def _build_price_predictor_history_payload(
    *,
    limit: int,
    top: int,
    metric: str,
    player_ids_param: str,
    directions_param: str,
    direction_filter: str | None,
) -> dict[str, Any]:
    # Get latest snapshot time from PriceSnapshot
    latest_snapshot = (
        PriceSnapshot.objects.order_by("-snapshot_time")
        .values("snapshot_time")
        .first()
    )
    if not latest_snapshot:
        raise LookupError("No snapshots available.")

    # Determine player IDs to track based on metric and parameters
    if player_ids_param:
        try:
            player_ids = [int(pid) for pid in player_ids_param.split(",") if pid.strip()]
        except ValueError as exc:
            raise ValueError("Invalid player_ids parameter.") from exc
        if len(player_ids) > PRICE_HISTORY_MAX_PLAYERS:
            raise ValueError(f"Select up to {PRICE_HISTORY_MAX_PLAYERS} players.")
        directions = [
            direction if direction in ("in", "out") else "in"
            for direction in directions_param.split(",")
            if direction.strip()
        ]
        if not directions:
            directions = ["in"] * len(player_ids)
        if len(directions) < len(player_ids):
            directions.extend(["in"] * (len(player_ids) - len(directions)))
    else:
        # Get latest snapshot data for sorting
        latest_snapshots = PriceSnapshot.objects.filter(
            snapshot_time=latest_snapshot["snapshot_time"]
        ).values("athlete_id", "transfers_in_event", "transfers_out_event", "selected_by_percent")

        latest_data = {
            snap["athlete_id"]: snap
            for snap in latest_snapshots
        }

        if metric == "ownership":
            sorted_by_ownership = sorted(
                latest_data.items(),
                key=lambda item: float(item[1].get("selected_by_percent") or 0),
                reverse=True,
            )
            player_ids = [item[0] for item in sorted_by_ownership[:top]]
            directions = ["in"] * len(player_ids)
        else:
            if direction_filter in ("in", "out"):
                value_key = "transfers_in_event" if direction_filter == "in" else "transfers_out_event"
                sorted_by_transfer = sorted(
                    latest_data.items(),
                    key=lambda item: item[1].get(value_key, 0),
                    reverse=True,
                )
                player_ids = [item[0] for item in sorted_by_transfer[:top]]
                directions = [direction_filter] * len(player_ids)
            else:
                sorted_by_in = sorted(
                    latest_data.items(),
                    key=lambda item: item[1].get("transfers_in_event", 0),
                    reverse=True,
                )
                sorted_by_out = sorted(
                    latest_data.items(),
                    key=lambda item: item[1].get("transfers_out_event", 0),
                    reverse=True,
                )
                player_ids = [item[0] for item in sorted_by_in[:top]] + [
                    item[0] for item in sorted_by_out[:top]
                ]
                directions = ["in"] * min(top, len(sorted_by_in)) + ["out"] * min(top, len(sorted_by_out))

    player_ids = [pid for pid in player_ids if pid]
    player_ids_set = set(player_ids)

    # Fetch athletes info
    players_lookup = {
        player.id: player
        for player in Athlete.objects.filter(id__in=player_ids_set).select_related("team")
    }

    # Get unique snapshot times (latest `limit` snapshots)
    snapshot_times = list(
        PriceSnapshot.objects.filter(athlete_id__in=player_ids_set)
        .order_by("-snapshot_time")
        .values_list("snapshot_time", flat=True)
        .distinct()[:limit]
    )
    snapshot_times.reverse()  # Order from oldest to newest

    if not snapshot_times:
        raise LookupError("No snapshots available.")

    # Fetch price snapshot data for all players and times at once
    price_snapshots = PriceSnapshot.objects.filter(
        athlete_id__in=player_ids_set,
        snapshot_time__in=snapshot_times
    ).values("athlete_id", "snapshot_time", "transfers_in_event", "transfers_out_event", "selected_by_percent")

    # Group by athlete and timestamp for fast lookup
    snapshot_data = {}
    for snap in price_snapshots:
        athlete_id = snap["athlete_id"]
        timestamp = snap["snapshot_time"]
        if athlete_id not in snapshot_data:
            snapshot_data[athlete_id] = {}
        snapshot_data[athlete_id][timestamp] = snap

    # Build series data
    series_points = [[] for _ in player_ids]
    for timestamp in snapshot_times:
        for index, (player_id, direction) in enumerate(zip(player_ids, directions)):
            snap = snapshot_data.get(player_id, {}).get(timestamp)
            if not snap:
                value = 0
            elif metric == "ownership":
                value = float(snap.get("selected_by_percent") or 0)
            else:
                value_key = "transfers_in_event" if direction == "in" else "transfers_out_event"
                value = snap.get(value_key, 0) or 0
            series_points[index].append({
                "timestamp": timestamp.isoformat(),
                "value": value,
            })

    # Build response series
    series = []
    for player_id, direction, points in zip(player_ids, directions, series_points):
        athlete = players_lookup.get(player_id)
        series.append({
            "player_id": player_id,
            "web_name": athlete.web_name if athlete else str(player_id),
            "team": athlete.team.short_name if athlete and athlete.team else None,
            "direction": direction,
            "metric": metric,
            "points": points,
        })

    return {
        "snapshot_count": len(snapshot_times),
        "latest_snapshot": latest_snapshot["snapshot_time"].isoformat(),
        "series": series,
    }


def _serialize_queryset(queryset, *, label: str, value_key: str) -> list[dict[str, Any]]:
    movers: list[PlayerMover] = []
    for record in queryset:
        mover = PlayerMover(
            id=record["id"],
            first_name=record["first_name"],
            second_name=record["second_name"],
            team=record.get("team__short_name"),
            value=float(record[value_key]) if record[value_key] is not None else 0.0,
            now_cost=record.get("now_cost"),
            total_points=record.get("total_points"),
            change_label=label,
            image_url=_player_image(record.get("photo")),
        )
        movers.append(mover.to_dict())
    return movers


def _candidate_value(candidate: OptimizationCandidate) -> float:
    if candidate.now_cost <= 0:
        return 0.0
    return candidate.predicted_points / candidate.now_cost


def _limit_candidates(candidates: Iterable[OptimizationCandidate], limit: int = 80) -> list[OptimizationCandidate]:
    candidates_list = list(candidates)
    top_by_score = sorted(candidates_list, key=lambda c: c.predicted_points, reverse=True)[:limit]
    top_by_value = sorted(candidates_list, key=_candidate_value, reverse=True)[:limit]
    combined = {c.id: c for c in top_by_score + top_by_value}
    return list(combined.values())


def _select_cheapest_squad(
    candidates_by_position: dict[int, list[OptimizationCandidate]],
    max_per_team: int,
) -> tuple[list[OptimizationCandidate], dict[int | None, int]] | None:
    squad: list[OptimizationCandidate] = []
    team_counts: dict[int | None, int] = defaultdict(int)

    for position, count in POSITION_LIMITS.items():
        picked = 0
        for candidate in sorted(candidates_by_position.get(position, []), key=lambda c: c.now_cost):
            if team_counts[candidate.team_id] >= max_per_team:
                continue
            squad.append(candidate)
            team_counts[candidate.team_id] += 1
            picked += 1
            if picked == count:
                break
        if picked < count:
            return None

    return squad, team_counts


def _improve_squad(
    squad: list[OptimizationCandidate],
    candidates_by_position: dict[int, list[OptimizationCandidate]],
    team_counts: dict[int | None, int],
    budget: int,
    max_per_team: int,
) -> list[OptimizationCandidate]:
    def total_cost(players: list[OptimizationCandidate]) -> int:
        return sum(player.now_cost for player in players)

    current_cost = total_cost(squad)

    while True:
        remaining_budget = budget - current_cost
        best_swap = None

        for index, player in enumerate(squad):
            for candidate in candidates_by_position.get(player.element_type, []):
                if candidate.id == player.id:
                    continue
                if any(existing.id == candidate.id for existing in squad):
                    continue
                if candidate.predicted_points <= player.predicted_points:
                    continue

                cost_delta = candidate.now_cost - player.now_cost
                if cost_delta > remaining_budget:
                    continue

                if candidate.team_id != player.team_id and team_counts[candidate.team_id] >= max_per_team:
                    continue

                score_delta = candidate.predicted_points - player.predicted_points
                swap_score = (score_delta, -cost_delta)
                if best_swap is None or swap_score > best_swap["score"]:
                    best_swap = {
                        "index": index,
                        "out": player,
                        "in": candidate,
                        "score": swap_score,
                        "cost_delta": cost_delta,
                    }

        if not best_swap:
            break

        outgoing = best_swap["out"]
        incoming = best_swap["in"]

        team_counts[outgoing.team_id] -= 1
        team_counts[incoming.team_id] += 1
        squad[best_swap["index"]] = incoming
        current_cost += best_swap["cost_delta"]

    return squad


def _pick_starting_xi(squad: list[OptimizationCandidate]) -> set[int]:
    gks = [player for player in squad if player.element_type == 1]
    defs = sorted([p for p in squad if p.element_type == 2], key=lambda p: p.predicted_points, reverse=True)
    mids = sorted([p for p in squad if p.element_type == 3], key=lambda p: p.predicted_points, reverse=True)
    fwds = sorted([p for p in squad if p.element_type == 4], key=lambda p: p.predicted_points, reverse=True)

    if not gks:
        return set()

    best_lineup = None
    best_score = -1.0
    best_ids: set[int] = set()

    for def_count, mid_count, fwd_count in VALID_FORMATIONS:
        if len(defs) < def_count or len(mids) < mid_count or len(fwds) < fwd_count:
            continue
        lineup = [max(gks, key=lambda p: p.predicted_points)]
        lineup += defs[:def_count] + mids[:mid_count] + fwds[:fwd_count]
        score = sum(p.predicted_points for p in lineup)
        if score > best_score:
            best_score = score
            best_lineup = lineup
            best_ids = {p.id for p in lineup}

    if best_lineup is None:
        best_ids = {p.id for p in gks}
        best_ids.update(p.id for p in defs[:3])
        best_ids.update(p.id for p in mids[:2])
        best_ids.update(p.id for p in fwds[:1])

    return best_ids


def _forecast_rows(start_gw: int, end_gw: int) -> list[dict]:
    """Points-forecast rows for the horizon, in the shape the solver expects."""
    from etl.models import ForecastPrediction

    season = ForecastPrediction.objects.order_by("-season").values_list("season", flat=True).first()
    if season is None:
        return []
    forecasts = list(
        ForecastPrediction.objects.filter(season=season, gameweek__gte=start_gw, gameweek__lte=end_gw)
        .values("element", "gameweek", "predicted_points")
    )
    if not forecasts or {f["gameweek"] for f in forecasts} != set(range(start_gw, end_gw + 1)):
        return []
    athletes = {
        a["id"]: a
        for a in Athlete.objects.filter(removed=False).values("id", "web_name", "element_type", "ep_next")
    }
    rows, covered = [], set()
    for f in forecasts:
        athlete = athletes.get(f["element"])
        if not athlete:
            continue
        covered.add(f["element"])
        rows.append({
            "athlete_id": f["element"], "game_week": f["gameweek"], "predicted_points": f["predicted_points"],
            "athlete__web_name": athlete["web_name"], "athlete__element_type": athlete["element_type"],
        })
    for athlete_id, athlete in athletes.items():
        if athlete_id in covered or athlete["ep_next"] is None:
            continue
        for game_week in range(start_gw, end_gw + 1):
            rows.append({
                "athlete_id": athlete_id, "game_week": game_week, "predicted_points": float(athlete["ep_next"]),
                "athlete__web_name": athlete["web_name"], "athlete__element_type": athlete["element_type"],
            })
    return rows


def _forecast_captain(next_gw: int) -> dict | None:
    """Top points forecast for the next gameweek among available players."""
    from etl.forecast.records import available_elements  # not .service: that loads pandas
    from etl.models import ForecastPrediction

    available = available_elements()
    for forecast in ForecastPrediction.objects.filter(gameweek=next_gw, horizon=1).order_by("-season", "-predicted_points")[:50]:
        if forecast.element in available and forecast.predicted_points > 0:
            return {"element": forecast.element, "predicted_points": forecast.predicted_points}
    return None


def _captain_record() -> dict:
    """What the captain card shows next to the pick: its backtest and its live record.

    The pick is shown whether or not the model passed (the user's call, Oct
    2026); ``experimental`` is true until it beats the simple rules.
    """
    from etl.forecast.records import captain_evaluation  # not .service: that loads pandas
    from etl.models import GameweekSummary, ShadowPick

    record = {"experimental": True, "backtest": None, "live": None}
    evaluation = captain_evaluation()
    if evaluation:
        summary = evaluation.summary
        chosen = summary.get("chosen", "v2")
        per_week = summary.get("captain_points_per_week", {})
        versus = summary.get("versus", {})
        record["experimental"] = not evaluation.accepted
        record["backtest"] = {
            "seasons": [f"{s}/{(s + 1) % 100:02d}" for s in summary.get("test_seasons", [])],
            "weeks": summary.get("weeks"),
            "model": per_week.get(chosen),
            "version": chosen,
            "passed": evaluation.accepted,
            "versus": [
                {"rule": rule, "label": label, "points": per_week.get(rule),
                 "difference": (versus.get(rule) or {}).get("mean"),
                 "low": (versus.get(rule) or {}).get("low"), "high": (versus.get(rule) or {}).get("high"),
                 "required": rule in summary.get("pass_baselines", [])}
                for rule, label in (("premium", "Priciest attacker"), ("form_scaled", "Form × fixtures"),
                                    ("regression", "Simple regression"), ("elite", "Top-100 managers"))
                if per_week.get(rule) is not None
            ],
        }
    season = GameweekSummary.objects.order_by("-season").values_list("season", flat=True).first()
    if season:
        totals: dict[str, list[int]] = {}
        settled_weeks = set(ShadowPick.objects.filter(season=season, strategy="model", actual_points__isnull=False)
                            .values_list("gameweek", flat=True))
        for strategy, points in ShadowPick.objects.filter(season=season, gameweek__in=settled_weeks,
                                                          actual_points__isnull=False).values_list("strategy", "actual_points"):
            totals.setdefault(strategy, []).append(points)
        if totals.get("model"):
            labels = dict(ShadowPick.STRATEGIES)
            record["live"] = {
                "season": f"{season}/{(season + 1) % 100:02d}",
                "weeks": len(totals["model"]),
                "rules": [{"rule": k, "label": labels.get(k, k), "points": round(sum(v) / len(v), 2), "weeks": len(v)}
                          for k, v in totals.items()],
            }
    return record


def _landing_payload() -> dict:
    current_gw = (
        AthleteStat.objects.aggregate(max_gw=Max("game_week"))["max_gw"]
        or 0
    )
    prev_gw = current_gw - 1 if current_gw else None
    next_gw = current_gw + 1 if current_gw else 1

    captain_prediction = None
    captain_status = "unvalidated"
    if settings.CAPTAIN_PICK_ENABLED:
        captain_prediction = (
            AthletePrediction.objects.filter(
                game_week=next_gw,
                # A zero projection means no model output, not a pick; show nothing.
                predicted_points__gt=0,
                athlete__removed=False,
                athlete__status__in=("a", "d"),
            )
            .select_related("athlete", "athlete__team")
            .order_by("-predicted_points")
            .first()
        )
        captain_status = "ok" if captain_prediction else "no_projection"
    captain_recommendation = None
    captain_record = None
    if captain_prediction is None and not settings.CAPTAIN_PICK_ENABLED:
        # The points forecast's pick, shown with its backtest and live record;
        # marked experimental until it beats the simple rules (_captain_record).
        captain_record = _captain_record()
        pick = _forecast_captain(next_gw)
        captain_status = "ok" if pick else "no_projection"
        if pick:
            athlete = Athlete.objects.select_related("team").get(id=pick["element"])
            captain_recommendation = {
                "athlete_id": athlete.id,
                "web_name": athlete.web_name,
                "team_short_name": athlete.team.short_name if athlete.team else None,
                "game_week": next_gw,
                "predicted_points": round(pick["predicted_points"], 2),
                "image_url": _player_image(athlete.photo),
                "source": "points_forecast",
                "experimental": captain_record["experimental"],
            }
    if captain_prediction:
        captain_athlete = captain_prediction.athlete
        captain_recommendation = {
            "athlete_id": captain_athlete.id,
            "web_name": captain_athlete.web_name,
            "team_short_name": captain_athlete.team.short_name if captain_athlete.team else None,
            "game_week": next_gw,
            "predicted_points": float(captain_prediction.predicted_points),
            "image_url": _player_image(captain_athlete.photo),
            "source": "stored_model_projection",
        }

    price_risers_qs = (
        Athlete.objects.filter(cost_change_event__gt=0)
        .select_related("team")
        .order_by("-cost_change_event")
        .values(
            "id",
            "first_name",
            "second_name",
            "team__short_name",
            "cost_change_event",
            "now_cost",
            "total_points",
            "photo",
        )[:10]
    )
    price_fallers_qs = (
        Athlete.objects.filter(cost_change_event__lt=0)
        .select_related("team")
        .order_by("cost_change_event")
        .values(
            "id",
            "first_name",
            "second_name",
            "team__short_name",
            "cost_change_event",
            "now_cost",
            "total_points",
            "photo",
        )[:10]
    )

    if current_gw:
        points_current_subquery = Subquery(
            AthleteStat.objects.filter(
                athlete_id=OuterRef("pk"), game_week=current_gw
            )
            .values("total_points")[:1]
        )
    else:
        points_current_subquery = Value(0)
    if prev_gw:
        points_prev_subquery = Subquery(
            AthleteStat.objects.filter(
                athlete_id=OuterRef("pk"), game_week=prev_gw
            )
            .values("total_points")[:1]
        )
    else:
        points_prev_subquery = Value(0)

    points_delta_qs = (
        Athlete.objects.annotate(
            points_current=Coalesce(points_current_subquery, Value(0)),
            points_prev=Coalesce(points_prev_subquery, Value(0)),
            points_delta=F("points_current") - F("points_prev"),
        )
        .filter(points_current__gt=0)
        .select_related("team")
        .order_by("-points_delta")
        .values(
            "id",
            "first_name",
            "second_name",
            "team__short_name",
            "points_delta",
            "points_current",
            "now_cost",
            "total_points",
            "photo",
        )[:10]
    )

    price_movers = {
        "risers": _serialize_queryset(
            price_risers_qs, label="Price ↑", value_key="cost_change_event"
        ),
        "fallers": _serialize_queryset(
            price_fallers_qs, label="Price ↓", value_key="cost_change_event"
        ),
    }

    points_movers = _serialize_queryset(
        points_delta_qs, label="Points Δ", value_key="points_delta"
    )

    snapshot_counts = {
        row["endpoint"]: row["count"]
        for row in RawEndpointSnapshot.objects.values("endpoint")
        .annotate(count=Count("id"))
        .order_by("endpoint")
    }

    last_updated = (
        RawEndpointSnapshot.objects.order_by("-updated_at")
        .values_list("updated_at", flat=True)
        .first()
    )

    if not last_updated:
        last_updated = (
            Athlete.objects.order_by("-updated_at")
            .values_list("updated_at", flat=True)
            .first()
        )

    total_points_current = (
        AthleteStat.objects.filter(game_week=current_gw)
        .aggregate(total=Coalesce(Sum("total_points"), Value(0)))
        .get("total")
        if current_gw
        else 0
    )
    total_transfers = Athlete.objects.aggregate(
        transfers=Coalesce(Sum("transfers_in_event"), Value(0))
    ).get("transfers")

    pulse_index = (
        (total_points_current or 0) * 0.6
        + (total_transfers or 0) * 0.001
        + (snapshot_counts.get("event-live", 0) * 0.05)
    )

    max_event = current_gw + 4 if current_gw else 4

    fixtures_qs = (
        Fixture.objects.filter(event__isnull=False)
        .filter(event__gte=current_gw if current_gw else 1)
        .filter(event__lte=max_event)
        .values(
            "event",
            "team_h_id",
            "team_a_id",
            "team_h_difficulty",
            "team_a_difficulty",
        )
    )

    team_difficulty: dict[int, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    for fixture in fixtures_qs:
        event = fixture["event"]
        team_h_id = fixture["team_h_id"]
        team_a_id = fixture["team_a_id"]
        if team_h_id:
            team_difficulty[team_h_id][event] += fixture["team_h_difficulty"] or 0
        if team_a_id:
            team_difficulty[team_a_id][event] += fixture["team_a_difficulty"] or 0

    team_lookup = {
        team.id: team.short_name or team.name
        for team in Team.objects.all().only("id", "name", "short_name")
    }

    upcoming_pressure = []
    horizon = range(current_gw + 1, current_gw + 5) if current_gw else range(1, 5)
    horizon_length = len(list(horizon))
    
    for team_id, events in team_difficulty.items():
        window_sum = sum(events.get(ev, 0) for ev in horizon)
        # Calculate average difficulty over the fixture window
        avg_difficulty = round(window_sum / horizon_length, 2) if horizon_length > 0 else 0
        upcoming_pressure.append(
            {
                "team": team_lookup.get(team_id, str(team_id)),
                "score": avg_difficulty,
            }
        )

    easiest = sorted(upcoming_pressure, key=lambda item: item["score"])[:5]
    hardest = sorted(upcoming_pressure, key=lambda item: item["score"], reverse=True)[:5]

    # Most transferred in players
    transfers_in_qs = (
        Athlete.objects.filter(transfers_in_event__gt=0)
        .select_related("team")
        .order_by("-transfers_in_event")
        .values(
            "id",
            "first_name",
            "second_name",
            "team__short_name",
            "transfers_in_event",
            "now_cost",
            "total_points",
            "photo",
        )[:10]
    )

    # Most transferred out players
    transfers_out_qs = (
        Athlete.objects.filter(transfers_out_event__gt=0)
        .select_related("team")
        .order_by("-transfers_out_event")
        .values(
            "id",
            "first_name",
            "second_name",
            "team__short_name",
            "transfers_out_event",
            "now_cost",
            "total_points",
            "photo",
        )[:10]
    )

    transfers_in = _serialize_queryset(
        transfers_in_qs, label="Transfers In", value_key="transfers_in_event"
    )
    transfers_out = _serialize_queryset(
        transfers_out_qs, label="Transfers Out", value_key="transfers_out_event"
    )

    # Player news - get all players with news, ordered by most recent
    player_news_qs = (
        Athlete.objects.filter(news__isnull=False)
        .exclude(news="")
        .select_related("team")
        .order_by("-news_added")
        .values(
            "id",
            "first_name",
            "second_name",
            "web_name",
            "team__short_name",
            "team__code",
            "news",
            "news_added",
            "photo",
        )[:50]  # Limit to 50 most recent news items
    )

    player_news = [
        {
            "id": item["id"],
            "first_name": item["first_name"],
            "second_name": item["second_name"],
            "web_name": item["web_name"],
            "team": item["team__short_name"],
            "team_code": item["team__code"],
            "news": item["news"],
            "news_added": item["news_added"].isoformat() if item["news_added"] else None,
            "image_url": _player_image(item["photo"]),
        }
        for item in player_news_qs
    ]

    response: dict[str, Any] = {
        "current_gameweek": current_gw,
        "captain_recommendation": captain_recommendation,
        "captain_status": captain_status,
        "captain_record": captain_record,
        "pulse": {
            "value": round(pulse_index, 2),
            "total_points_current": total_points_current,
            "total_transfers_in_event": total_transfers,
            "snapshot_counts": snapshot_counts,
            "last_updated": last_updated.isoformat() if last_updated else None,
        },
        "movers": {
            "price": price_movers,
            "points": points_movers,
        },
        "transfers": {
            "in": transfers_in,
            "out": transfers_out,
        },
        "fixture_pressure": {
            "easiest": easiest,
            "hardest": hardest,
        },
        "news": player_news,
        "deadline": _next_deadline(),
    }

    return response


LANDING_TTL = 60


@require_GET
def landing_snapshot(request):
    # Built once a minute rather than per request: it takes 2-4 s, and Render's
    # health check calls it every few seconds on top of the homepage's visitors.
    payload = cache.get(LANDING_CACHE_KEY)
    if payload is None:
        payload = _landing_payload()
        cache.set(LANDING_CACHE_KEY, payload, LANDING_TTL)
    return JsonResponse(payload)


def _next_deadline() -> dict | None:
    """The next FPL deadline, for the countdown on Home."""
    from etl.models import GameweekSummary

    season = GameweekSummary.objects.aggregate(s=Max("season"))["s"]
    nxt = GameweekSummary.objects.filter(season=season, deadline_time__gt=timezone.now()).order_by("gameweek").first()
    return {"gameweek": nxt.gameweek, "time": nxt.deadline_time.isoformat()} if nxt else None


@require_GET
def fixtures_by_gameweek(request):
    """Return fixtures for a specific gameweek with difficulty ratings."""
    gw_param = request.GET.get("gameweek")
    
    if gw_param:
        try:
            target_gw = int(gw_param)
        except ValueError:
            return JsonResponse({"error": "Invalid gameweek parameter"}, status=400)
    else:
        # Get current gameweek from max AthleteStat game_week
        current_gw = (
            AthleteStat.objects.aggregate(max_gw=Max("game_week"))["max_gw"] or 1
        )
        
        # Check if all fixtures in current gameweek are finished
        # If so, show the next gameweek
        current_gw_fixtures = Fixture.objects.filter(event=current_gw)
        if current_gw_fixtures.exists():
            all_finished = all(f.finished for f in current_gw_fixtures)
            if all_finished:
                # Move to next gameweek
                target_gw = current_gw + 1
            else:
                target_gw = current_gw
        else:
            target_gw = current_gw
    
    fixtures_qs = (
        Fixture.objects.filter(event=target_gw)
        .select_related("team_h", "team_a")
        .order_by("kickoff_time", "id")
    )
    
    fixtures_data = []
    for fixture in fixtures_qs:
        fixtures_data.append({
            "id": fixture.id,
            "event": fixture.event,
            "kickoff_time": fixture.kickoff_time.isoformat() if fixture.kickoff_time else None,
            "team_h": fixture.team_h.name if fixture.team_h else None,
            "team_h_short": fixture.team_h.short_name if fixture.team_h else None,
            "team_h_id": fixture.team_h.id if fixture.team_h else None,
            "team_h_code": fixture.team_h.code if fixture.team_h else None,
            "team_a": fixture.team_a.name if fixture.team_a else None,
            "team_a_short": fixture.team_a.short_name if fixture.team_a else None,
            "team_a_id": fixture.team_a.id if fixture.team_a else None,
            "team_a_code": fixture.team_a.code if fixture.team_a else None,
            "team_h_difficulty": fixture.team_h_difficulty,
            "team_a_difficulty": fixture.team_a_difficulty,
            "team_h_score": fixture.team_h_score,
            "team_a_score": fixture.team_a_score,
            "finished": fixture.finished,
            "started": fixture.started,
        })
    
    available_gameweeks = list(
        Fixture.objects.filter(event__isnull=False)
        .values_list("event", flat=True)
        .distinct()
        .order_by("event")
    )
    
    return JsonResponse({
        "gameweek": target_gw,
        "fixtures": fixtures_data,
        "available_gameweeks": available_gameweeks,
    })


def _model_cells(cell, home: bool) -> dict:
    """A side's clean-sheet chance and projected goals from the fixture model."""
    if not cell:
        return {"clean_sheet": None, "goals_for": None, "goals_against": None}
    return {
        "clean_sheet": cell["homeCleanSheet" if home else "awayCleanSheet"],
        "goals_for": cell["homeGoals" if home else "awayGoals"],
        "goals_against": cell["awayGoals" if home else "homeGoals"],
    }


@require_GET
def fixtures_ticker(request):
    """Return official FDR and available market-implied fixture difficulty."""
    horizon = int_param(request, "horizon", 5, 1, 38)  # up to the rest of the season (fixture runs)

    current_gw = (
        AthleteStat.objects.aggregate(max_gw=Max("game_week"))["max_gw"] or 1
    )
    start_gw = current_gw + 1
    # ?start= steps the window through the season (never before the next gameweek).
    start_gw = int_param(request, "start", start_gw, start_gw, 38)
    end_gw = min(38, start_gw + horizon - 1)

    from etl.services.fixture_model import projections as fixture_projections

    model = fixture_projections() or {}
    model_fixtures = model.get("fixtures", {})

    fixtures_qs = (
        Fixture.objects.filter(event__gte=start_gw, event__lte=end_gw)
        .select_related("team_h", "team_a")
        .order_by("event")
    )

    team_rows: dict[int, dict[str, Any]] = {}
    for team in Team.objects.all().order_by("short_name"):
        team_rows[team.id] = {
            "team_id": team.id,
            "team_name": team.name,
            "team_short_name": team.short_name,
            "fixtures": [],
        }

    market_lookup: dict[tuple[str, int], dict[str, float]] = {}
    market_snapshot_date = None
    market_source = None
    odds_rows = (
        FixtureOdds.objects.filter(
            fixture__fixture__event__gte=start_gw,
            fixture__fixture__event__lte=end_gw,
        )
        .select_related("fixture__fixture__team_h", "fixture__fixture__team_a")
        .order_by("-last_updated")
    )
    for odds in odds_rows:
        fixture = odds.fixture.fixture
        probabilities = remove_vig(odds.home_odds, odds.draw_odds, odds.away_odds)
        if fixture is None or probabilities is None:
            continue
        home_win, _, away_win = probabilities
        for team, win_probability in ((fixture.team_h, home_win), (fixture.team_a, away_win)):
            if team is None:
                continue
            market_lookup[(team.short_name, fixture.event)] = {
                "win_probability": round(win_probability, 4),
                "odds_difficulty": 1 if win_probability >= .65 else 2 if win_probability >= .50 else 3 if win_probability >= .35 else 4 if win_probability >= .22 else 5,
            }
        if market_snapshot_date is None:
            market_snapshot_date = odds.last_updated.date().isoformat()
        market_source = "live fixture odds database"

    for fixture in fixtures_qs:
        if fixture.team_h_id in team_rows:
            market = market_lookup.get((fixture.team_h.short_name, fixture.event)) if fixture.team_h else None
            team_rows[fixture.team_h_id]["fixtures"].append({
                "event": fixture.event,
                "opponent": fixture.team_a.short_name if fixture.team_a else None,
                "location": "H",
                "fixture_id": fixture.id,
                "difficulty": fixture.team_h_difficulty,
                **(market or {"win_probability": None, "odds_difficulty": None}),
                **_model_cells(model_fixtures.get(str(fixture.id)), home=True),
            })
        if fixture.team_a_id in team_rows:
            market = market_lookup.get((fixture.team_a.short_name, fixture.event)) if fixture.team_a else None
            team_rows[fixture.team_a_id]["fixtures"].append({
                "event": fixture.event,
                "opponent": fixture.team_h.short_name if fixture.team_h else None,
                "location": "A",
                "fixture_id": fixture.id,
                "difficulty": fixture.team_a_difficulty,
                **(market or {"win_probability": None, "odds_difficulty": None}),
                **_model_cells(model_fixtures.get(str(fixture.id)), home=False),
            })

    response_rows = []
    for team_id, row in team_rows.items():
        fixtures = sorted(row["fixtures"], key=lambda f: f["event"])
        avg_difficulty = None
        difficulties = [f["difficulty"] for f in fixtures if f["difficulty"]]
        if difficulties:
            avg_difficulty = round(sum(difficulties) / len(difficulties), 2)
        market_probabilities = [f["win_probability"] for f in fixtures if f.get("win_probability") is not None]
        probability_win_all = None
        probability_at_least_one = None
        if market_probabilities:
            probability_win_all = math.prod(market_probabilities)
            probability_at_least_one = 1 - math.prod(1 - probability for probability in market_probabilities)
        response_rows.append({
            **row,
            "fixtures": fixtures,
            "avg_difficulty": avg_difficulty,
            "expected_market_wins": round(sum(market_probabilities), 4) if market_probabilities else None,
            "probability_win_all": round(probability_win_all, 4) if probability_win_all is not None else None,
            "probability_at_least_one": round(probability_at_least_one, 4) if probability_at_least_one is not None else None,
            "market_fixture_count": len(market_probabilities),
            # Fixture model totals over the window (blank weeks add nothing; doubles add twice).
            "expected_clean_sheets": round(sum(f["clean_sheet"] for f in fixtures if f.get("clean_sheet") is not None), 3) if model_fixtures else None,
            "expected_goals_for": round(sum(f["goals_for"] for f in fixtures if f.get("goals_for") is not None), 2) if model_fixtures else None,
            "expected_goals_against": round(sum(f["goals_against"] for f in fixtures if f.get("goals_against") is not None), 2) if model_fixtures else None,
        })

    return JsonResponse({
        "model": {"available": bool(model_fixtures), "record": model.get("record")},
        "current_gameweek": current_gw,
        "start_gameweek": start_gw,
        "end_gameweek": end_gw,
        "horizon": end_gw - start_gw + 1,
        "market": {
            "available": bool(market_lookup),
            "snapshot_date": market_snapshot_date,
            "source": market_source,
            "priced_fixture_count": len(market_lookup) // 2,
            "total_fixture_count": fixtures_qs.count(),
            "type": "1X2 match-result odds",
            "includes_clean_sheet_odds": False,
            "note": "Win probabilities are derived from margin-normalized home/draw/away prices. They are not clean-sheet probabilities.",
        },
        "teams": response_rows,
    })


@require_GET
@rate_limit("image-proxy", 120, 60)
def image_proxy(request):
    """Proxy image requests to avoid client-side CORS issues."""
    url = request.GET.get("url")
    if not url:
        return JsonResponse({"error": "Missing url parameter."}, status=400)

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return JsonResponse({"error": "Invalid URL scheme."}, status=400)

    allowed_hosts = {
        "resources.premierleague.com",
        "fantasy.premierleague.com",
    }
    if parsed.netloc not in allowed_hosts:
        return JsonResponse({"error": "Host not allowed."}, status=400)

    try:
        response = requests.get(url, timeout=10)
    except requests.RequestException as exc:
        logger.warning("FPL API request failed: %s", exc)
        return JsonResponse({"error": "Could not reach the FPL API. Please try again."}, status=500)

    if response.status_code != 200:
        return JsonResponse({"error": "Failed to fetch image."}, status=response.status_code)

    content_type = response.headers.get("Content-Type", "image/png")
    return HttpResponse(response.content, content_type=content_type)


@require_GET
def price_change_predictor(request):
    """Return heuristic price rise/fall signals based on transfer momentum."""
    limit = int_param(request, "limit", 20, 10, 50)
    cache_key = _price_change_predictor_cache_key(limit)
    cached_response = cache.get(cache_key)
    if cached_response:
        return JsonResponse(cached_response)

    payload = _build_price_change_predictor_payload(limit)
    cache.set(cache_key, payload, CACHE_TIMEOUT_30M)
    return JsonResponse(payload)


@require_GET
def price_predictor_history(request):
    """Return transfer momentum history for selected players."""
    limit = int_param(request, "limit", 30, 5, 90)
    top = int_param(request, "top", 5, 3, 10)
    metric = request.GET.get("metric", "transfers")
    if metric not in ("transfers", "ownership"):
        return JsonResponse({"error": "Invalid metric parameter."}, status=400)

    player_ids_param = request.GET.get("player_ids", "")
    directions_param = request.GET.get("directions", "")
    direction_filter = request.GET.get("direction")
    if direction_filter not in ("in", "out"):
        direction_filter = None  # anything else already meant "both"

    # A hand-picked player list is free text, so it is answered fresh each time:
    # caching it would let anyone fill Redis with one key per spelling.
    cache_key = None if player_ids_param else _price_predictor_history_cache_key(
        limit,
        top,
        metric,
        direction_filter,
        "",
        "",
    )
    cached_response = cache.get(cache_key) if cache_key else None
    if cached_response:
        return JsonResponse(cached_response)

    try:
        payload = _build_price_predictor_history_payload(
            limit=limit,
            top=top,
            metric=metric,
            player_ids_param=player_ids_param,
            directions_param=directions_param,
            direction_filter=direction_filter,
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    except LookupError as exc:
        return JsonResponse({"error": str(exc)}, status=404)

    if cache_key:
        cache.set(cache_key, payload, CACHE_TIMEOUT_30M)
    return JsonResponse(payload)



@require_GET
def players_list(request):
    """Return all players with key stats for player grid view."""
    search = request.GET.get("search", "").strip()[:PLAYERS_SEARCH_MAX_LENGTH]
    team_filter = request.GET.get("team", "").strip().upper()[:10]
    page = int_param(request, "page", 1, 1, 100_000)
    page_size = int_param(request, "page_size", 50, 10, 1000)  # the Players page asks for 1000

    # Only the shapes the site itself asks for are cached, so the set of keys
    # stays small: no free-text search, and one of a few page sizes. Anything
    # else is answered straight from the database.
    cacheable = not search and page_size in PLAYERS_CACHED_PAGE_SIZES
    # availability_version() moves when the 15-minute pass sees new team news or
    # a price change, so this list never serves the morning's flags all day.
    cache_key = (f"players_list:team={team_filter}:page={page}:size={page_size}"
                 f":v6:a{availability_version()}")

    cached_response = cache.get(cache_key) if cacheable else None
    if cached_response:
        return JsonResponse(cached_response)
    
    # Default sorting by total_points descending. Players the ETL marked as
    # removed have left the league (or lost their ID to a new signing), so
    # they must not appear in the browsable list.
    players_qs = (
        Athlete.objects.select_related("team")
        .filter(removed=False)
        .order_by("-total_points")
    )
    
    if search:
        players_qs = players_qs.filter(
            Q(first_name__icontains=search)
            | Q(second_name__icontains=search)
            | Q(web_name__icontains=search)
        )
    
    if team_filter:
        players_qs = players_qs.filter(team__short_name__iexact=team_filter)
    
    # Calculate pagination
    total_count = players_qs.count()
    total_pages = (total_count + page_size - 1) // page_size  # Ceiling division
    start_idx = (page - 1) * page_size
    end_idx = start_idx + page_size
    
    # Get current gameweek for FDR calculation
    current_gw = (
        AthleteStat.objects.aggregate(max_gw=Max("game_week"))["max_gw"] or 1
    )

    # Pre-fetch all upcoming fixtures for all teams in ONE query
    upcoming_fixtures = {}
    fixtures_qs = Fixture.objects.filter(
        event__gte=current_gw + 1,
        event__lte=current_gw + 3,
    ).select_related("team_h", "team_a").order_by("event")

    # Group fixtures by team_id for fast lookup
    for fixture in fixtures_qs:
        if fixture.team_h_id:
            if fixture.team_h_id not in upcoming_fixtures:
                upcoming_fixtures[fixture.team_h_id] = []
            upcoming_fixtures[fixture.team_h_id].append(("home", fixture))
        if fixture.team_a_id:
            if fixture.team_a_id not in upcoming_fixtures:
                upcoming_fixtures[fixture.team_a_id] = []
            upcoming_fixtures[fixture.team_a_id].append(("away", fixture))

    # Calculate stats for last 3 gameweeks
    start_gw = max(1, current_gw - 2)
    stats_last_3 = {}

    stats_qs = AthleteStat.objects.filter(
        game_week__gte=start_gw,
        game_week__lte=current_gw
    ).values("athlete_id", "total_points", "minutes")

    for stat in stats_qs:
        athlete_id = stat["athlete_id"]
        if athlete_id not in stats_last_3:
            stats_last_3[athlete_id] = {"points": 0, "minutes": 0}
        stats_last_3[athlete_id]["points"] += stat["total_points"]
        stats_last_3[athlete_id]["minutes"] += stat["minutes"]

    # Prefetch predictions for next GW to avoid N+1
    predictions_qs = AthletePrediction.objects.filter(game_week=current_gw + 1)
    players_qs_paginated = players_qs[start_idx:end_idx].prefetch_related(
        Prefetch(
            "predictions",
            queryset=predictions_qs,
            to_attr="next_gw_predictions"
        )
    )

    players_page = list(players_qs_paginated)
    expected_clean_sheets = chart_lab.expected_clean_sheets(player.id for player in players_page)
    set_piece_roles = set_pieces.roles()

    # Calculate average FDR for next 3 fixtures per player (paginated)
    players_data = []
    for player in players_page:
        team = player.team
        team_id = team.id if team else None
        avg_fdr = None
        
        if team_id and team_id in upcoming_fixtures:
            # Get FDR values from pre-fetched fixtures
            fdr_values = []
            for location, fixture in upcoming_fixtures[team_id][:3]:
                if location == "home" and fixture.team_h_difficulty:
                    fdr_values.append(fixture.team_h_difficulty)
                elif location == "away" and fixture.team_a_difficulty:
                    fdr_values.append(fixture.team_a_difficulty)
            
            if fdr_values:
                avg_fdr = round(sum(fdr_values) / len(fdr_values), 1)
        
        # Get last 3 GW stats
        last_3 = stats_last_3.get(player.id, {"points": 0, "minutes": 0})
        
        players_data.append({
            "id": player.id,
            "first_name": player.first_name,
            "second_name": player.second_name,
            "web_name": player.web_name,
            "team": team.short_name if team else None,
            "team_id": team_id,
            "team_code": team.code if team else None,
            "now_cost": player.now_cost,
            "total_points": player.total_points,
            "form": float(player.form) if player.form else None,
            "avg_fdr": avg_fdr,
            "element_type": player.element_type,
            "image_url": _player_image(player.photo),
            "news": player.news,
            "news_added": player.news_added.isoformat() if player.news_added else None,
            "status": player.status,
            # FPL's chance of playing next round (null when there's no flag).
            "chance": player.chance_of_playing_next_round,
            # Set pieces he takes most for his club this season (Opta counts).
            "set_pieces": set_piece_roles.get(player.id, []),
            # Performance stats
            "minutes": player.minutes,
            "goals_scored": player.goals_scored,
            "assists": player.assists,
            "clean_sheets": player.clean_sheets,
            "goals_conceded": player.goals_conceded,
            "bonus": player.bonus,
            "bps": player.bps,
            "selected_by_percent": float(player.selected_by_percent) if player.selected_by_percent else None,
            "expected_goals": float(player.expected_goals) if player.expected_goals else None,
            "expected_assists": float(player.expected_assists) if player.expected_assists else None,
            # Estimated, not an FPL field; see chart_lab.expected_clean_sheet_chance.
            "expected_clean_sheets": round(expected_clean_sheets.get(player.id, 0.0), 2),
            "points_last_3": last_3["points"],
            "minutes_last_3": last_3["minutes"],
            # Predicted Points (Next GW) - use prefetched data
            "ep_next": float(player.next_gw_predictions[0].predicted_points) if player.next_gw_predictions else None,
        })
    
    response_data = {
        "players": players_data,
        "count": len(players_data),
        "total": total_count,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "has_next": page < total_pages,
        "has_previous": page > 1,
    }
    
    # One hour, not 24: the key changes with team news (above), and copies left
    # under an old key should not sit in the small shared Redis for a day. Empty
    # pages (an unknown club, a page past the end) are not kept: there is no end
    # to those.
    if cacheable and players_data:
        cache.set(cache_key, response_data, CACHE_TIMEOUT_1H)
    
    return JsonResponse(response_data)


@require_GET
@require_GET
def player_gameweeks(request, player_id):
    """Per-gameweek FPL stat log plus same-position percentiles."""
    athlete = Athlete.objects.filter(id=player_id).first()
    if not athlete:
        return JsonResponse({"error": "Player not found"}, status=404)
    return JsonResponse(build_player_gameweeks(athlete))


def player_detail(request, player_id):
    """Return detailed stats for a specific player."""
    try:
        player = Athlete.objects.select_related("team").get(id=player_id)
    except Athlete.DoesNotExist:
        return JsonResponse({"error": "Player not found"}, status=404)
    
    team = player.team
    
    # Get current gameweek for FDR calculation
    current_gw = (
        AthleteStat.objects.aggregate(max_gw=Max("game_week"))["max_gw"] or 1
    )
    
    # Calculate average FDR for next 3 fixtures
    avg_fdr = None
    if team:
        upcoming_fixtures = Fixture.objects.filter(
            Q(team_h_id=team.id) | Q(team_a_id=team.id),
            event__gte=current_gw + 1,
            event__lte=current_gw + 3,
        ).order_by("event")[:3]
        
        fdr_values = []
        for fixture in upcoming_fixtures:
            if fixture.team_h and fixture.team_h.id == team.id and fixture.team_h_difficulty:
                fdr_values.append(fixture.team_h_difficulty)
            elif fixture.team_a and fixture.team_a.id == team.id and fixture.team_a_difficulty:
                fdr_values.append(fixture.team_a_difficulty)
        
        if fdr_values:
            avg_fdr = round(sum(fdr_values) / len(fdr_values), 1)

    # Named upcoming fixtures so the compare view can show who a player
    # actually faces rather than a single averaged difficulty number.
    upcoming_fixtures = []
    if team:
        for fixture in (
            Fixture.objects.filter(
                Q(team_h_id=team.id) | Q(team_a_id=team.id),
                event__gte=current_gw + 1,
            )
            .select_related("team_h", "team_a")
            .order_by("event", "kickoff_time")[:5]
        ):
            is_home = fixture.team_h_id == team.id
            opponent = fixture.team_a if is_home else fixture.team_h
            difficulty = (
                fixture.team_h_difficulty if is_home else fixture.team_a_difficulty
            )
            upcoming_fixtures.append(
                {
                    "event": fixture.event,
                    "opponent": opponent.short_name or opponent.name if opponent else None,
                    "is_home": is_home,
                    "difficulty": difficulty,
                }
            )
    
    # Build comprehensive player data
    player_data = {
        # Basic Info
        "id": player.id,
        "first_name": player.first_name,
        "second_name": player.second_name,
        "web_name": player.web_name,
        "team": team.short_name if team else None,
        "team_id": team.id if team else None,
        "team_code": team.code if team else None,
        "element_type": player.element_type,
        "image_url": _player_image(player.photo),
        "status": player.status,
        "news": player.news,
        "news_added": player.news_added.isoformat() if player.news_added else None,
        
        # Cost & Ownership
        "now_cost": player.now_cost,
        "cost_change_event": player.cost_change_event,
        "cost_change_start": player.cost_change_start,
        "selected_by_percent": float(player.selected_by_percent) if player.selected_by_percent else None,
        
        # Points & Form
        "total_points": player.total_points,
        "event_points": player.event_points,
        "points_per_game": float(player.points_per_game) if player.points_per_game else None,
        "form": float(player.form) if player.form else None,
        # Official FPL expected points. Unlike our stored model predictions
        # these come straight from the bootstrap, so the UI can label them.
        "ep_this": float(player.ep_this) if player.ep_this is not None else None,
        "ep_next": float(player.ep_next) if player.ep_next is not None else None,
        "value_form": float(player.value_form) if player.value_form else None,
        "value_season": float(player.value_season) if player.value_season else None,
        
        # Transfers
        "transfers_in": player.transfers_in,
        "transfers_in_event": player.transfers_in_event,
        "transfers_out": player.transfers_out,
        "transfers_out_event": player.transfers_out_event,
        
        # Performance Stats
        "minutes": player.minutes,
        "goals_scored": player.goals_scored,
        "assists": player.assists,
        "clean_sheets": player.clean_sheets,
        "goals_conceded": player.goals_conceded,
        "own_goals": player.own_goals,
        "penalties_saved": player.penalties_saved,
        "penalties_missed": player.penalties_missed,
        "yellow_cards": player.yellow_cards,
        "red_cards": player.red_cards,
        "saves": player.saves,
        "bonus": player.bonus,
        "bps": player.bps,
        "starts": player.starts,
        
        # Advanced Stats (ICT)
        "influence": float(player.influence) if player.influence else None,
        "creativity": float(player.creativity) if player.creativity else None,
        "threat": float(player.threat) if player.threat else None,
        "ict_index": float(player.ict_index) if player.ict_index else None,
        
        # Expected Stats
        "expected_goals": float(player.expected_goals) if player.expected_goals else None,
        "expected_assists": float(player.expected_assists) if player.expected_assists else None,
        "expected_goal_involvements": float(player.expected_goal_involvements) if player.expected_goal_involvements else None,
        "expected_goals_conceded": float(player.expected_goals_conceded) if player.expected_goals_conceded else None,
        
        # Per 90 Stats
        "expected_goals_per_90": float(player.expected_goals_per_90) if player.expected_goals_per_90 else None,
        "expected_assists_per_90": float(player.expected_assists_per_90) if player.expected_assists_per_90 else None,
        "expected_goal_involvements_per_90": float(player.expected_goal_involvements_per_90) if player.expected_goal_involvements_per_90 else None,
        "expected_goals_conceded_per_90": float(player.expected_goals_conceded_per_90) if player.expected_goals_conceded_per_90 else None,
        "goals_conceded_per_90": float(player.goals_conceded_per_90) if player.goals_conceded_per_90 else None,
        "saves_per_90": float(player.saves_per_90) if player.saves_per_90 else None,
        "starts_per_90": float(player.starts_per_90) if player.starts_per_90 else None,
        "clean_sheets_per_90": float(player.clean_sheets_per_90) if player.clean_sheets_per_90 else None,
        
        # Rankings
        "influence_rank": player.influence_rank,
        "influence_rank_type": player.influence_rank_type,
        "creativity_rank": player.creativity_rank,
        "creativity_rank_type": player.creativity_rank_type,
        "threat_rank": player.threat_rank,
        "threat_rank_type": player.threat_rank_type,
        "ict_index_rank": player.ict_index_rank,
        "ict_index_rank_type": player.ict_index_rank_type,
        "now_cost_rank": player.now_cost_rank,
        "now_cost_rank_type": player.now_cost_rank_type,
        "form_rank": player.form_rank,
        "form_rank_type": player.form_rank_type,
        "points_per_game_rank": player.points_per_game_rank,
        "points_per_game_rank_type": player.points_per_game_rank_type,
        "selected_rank": player.selected_rank,
        "selected_rank_type": player.selected_rank_type,
        
        # Set Pieces
        "corners_and_indirect_freekicks_order": player.corners_and_indirect_freekicks_order,
        "corners_and_indirect_freekicks_text": player.corners_and_indirect_freekicks_text,
        "direct_freekicks_order": player.direct_freekicks_order,
        "direct_freekicks_text": player.direct_freekicks_text,
        "penalties_order": player.penalties_order,
        "penalties_text": player.penalties_text,
        
        # Fixtures
        "avg_fdr": avg_fdr,
        "upcoming_fixtures": upcoming_fixtures,
        "next_gameweek": current_gw + 1,
        
        # Chance of Playing
        "chance_of_playing_this_round": player.chance_of_playing_this_round,
        "chance_of_playing_next_round": player.chance_of_playing_next_round,
        
        # Available Heatmaps
        "available_heatmaps": list(
            SofasportHeatmap.objects.filter(
                athlete=player,
                fixture__fixture__event__isnull=False,
            )
            .values_list("fixture__fixture__event", flat=True)
            .order_by("-fixture__fixture__event")
            .distinct()
        ),
        
        # Predicted Points (Next 5 GWs)
        "upcoming_predictions": [
            {
                "game_week": p.game_week,
                "predicted_points": float(p.predicted_points),
                "clean_sheet_prob": float(p.clean_sheet_prob) if p.clean_sheet_prob else None,
                "goal_prob": float(p.goal_prob) if p.goal_prob else None,
                "assist_prob": float(p.assist_prob) if p.assist_prob else None,
                "bonus_prob": float(p.bonus_prob) if p.bonus_prob else None,
            }
            for p in AthletePrediction.objects.filter(
                athlete=player,
                game_week__gte=current_gw + 1,
                game_week__lte=current_gw + 5
            ).order_by("game_week")
        ],
    }
    
    return JsonResponse(player_data)


@require_GET
def dream_team(request):
    """
    Calculate and return the dream team (11 starters + 4 bench).
    
    Selection criteria:
    - Score = (total_points * 0.3) + (inverted_fdr * 0.4) + (form * 0.3)
    - FDR is inverted: lower is better, so we use (6 - fdr) to make higher scores better
    - Formation: 1 GKP, 4 DEF, 3 MID, 3 FWD (best 11)
    - Bench: 1 GKP, 1 DEF, 1 MID, 1 FWD
    - In case of tie, choose cheaper player
    """
    # Check cache first - Dream Team calculation is expensive
    cache_key = "dream_team:v1"
    cached_response = cache.get(cache_key)
    if cached_response:
        return JsonResponse(cached_response)
    
    # Get current gameweek for FDR calculation
    current_gw = (
        AthleteStat.objects.aggregate(max_gw=Max("game_week"))["max_gw"] or 1
    )
    
    # Pre-fetch all upcoming fixtures for all teams in ONE query
    upcoming_fixtures = {}
    fixtures_qs = Fixture.objects.filter(
        event__gte=current_gw + 1,
        event__lte=current_gw + 3,
    ).select_related("team_h", "team_a").order_by("event")
    
    # Group fixtures by team_id for fast lookup
    for fixture in fixtures_qs:
        if fixture.team_h_id:
            if fixture.team_h_id not in upcoming_fixtures:
                upcoming_fixtures[fixture.team_h_id] = []
            upcoming_fixtures[fixture.team_h_id].append(("home", fixture))
        if fixture.team_a_id:
            if fixture.team_a_id not in upcoming_fixtures:
                upcoming_fixtures[fixture.team_a_id] = []
            upcoming_fixtures[fixture.team_a_id].append(("away", fixture))
    
    # Get all players with team info - only those with points
    players_qs = Athlete.objects.select_related("team").filter(
        total_points__gt=0  # Only active players
    )
    
    # Calculate scores for all players
    players_with_scores = []
    for player in players_qs:
        team = player.team
        team_id = team.id if team else None
        
        # Calculate average FDR for next 3 fixtures using pre-fetched data
        avg_fdr = 3.0  # Default neutral FDR
        if team_id and team_id in upcoming_fixtures:
            fdr_values = []
            for location, fixture in upcoming_fixtures[team_id][:3]:
                if location == "home" and fixture.team_h_difficulty:
                    fdr_values.append(fixture.team_h_difficulty)
                elif location == "away" and fixture.team_a_difficulty:
                    fdr_values.append(fixture.team_a_difficulty)
            
            if fdr_values:
                avg_fdr = sum(fdr_values) / len(fdr_values)
        
        # Normalize and calculate weighted score
        # Points: use as-is (already a good scale)
        # FDR: invert so lower difficulty = higher score (6 - fdr, where fdr is 1-5)
        # Form: use as-is (already 0-10 scale)
        points_score = float(player.total_points or 0)
        fdr_score = 6.0 - avg_fdr  # Invert: easier fixtures = higher score
        form_score = float(player.form or 0)
        
        # Weighted score: points (30%), fdr (40%), form (30%)
        weighted_score = (points_score * 0.3) + (fdr_score * 0.4) + (form_score * 0.3)
        
        players_with_scores.append({
            "id": player.id,
            "first_name": player.first_name,
            "second_name": player.second_name,
            "web_name": player.web_name,
            "team": team.short_name if team else None,
            "team_id": team_id,
            "team_code": team.code if team else None,
            "element_type": player.element_type,
            "now_cost": player.now_cost,
            "total_points": player.total_points,
            "form": form_score,
            "avg_fdr": round(avg_fdr, 1),
            "image_url": _player_image(player.photo),
            "weighted_score": round(weighted_score, 2),
        })
    
    # Sort by weighted_score (desc), then by now_cost (asc) for ties
    players_with_scores.sort(key=lambda x: (-x["weighted_score"], x["now_cost"]))
    
    # Separate by position
    goalkeepers = [p for p in players_with_scores if p["element_type"] == 1]
    defenders = [p for p in players_with_scores if p["element_type"] == 2]
    midfielders = [p for p in players_with_scores if p["element_type"] == 3]
    forwards = [p for p in players_with_scores if p["element_type"] == 4]
    
    # Select dream team: 1-4-3-3 formation + bench
    starting_11 = {
        "goalkeeper": goalkeepers[0] if goalkeepers else None,
        "defenders": defenders[:4],
        "midfielders": midfielders[:3],
        "forwards": forwards[:3],
    }
    
    # Bench: 1 GKP, 1 DEF, 1 MID, 1 FWD (next best in each position)
    bench = {
        "goalkeeper": goalkeepers[1] if len(goalkeepers) > 1 else None,
        "defender": defenders[4] if len(defenders) > 4 else None,
        "midfielder": midfielders[3] if len(midfielders) > 3 else None,
        "forward": forwards[3] if len(forwards) > 3 else None,
    }
    
    # Calculate team stats
    all_selected = (
        [starting_11["goalkeeper"]] + 
        starting_11["defenders"] + 
        starting_11["midfielders"] + 
        starting_11["forwards"]
    )
    all_selected = [p for p in all_selected if p is not None]
    
    bench_players = [p for p in bench.values() if p is not None]
    
    total_cost = sum(p["now_cost"] for p in all_selected + bench_players)
    total_points = sum(p["total_points"] for p in all_selected)
    avg_form = sum(p["form"] for p in all_selected) / len(all_selected) if all_selected else 0
    
    response_data = {
        "starting_11": starting_11,
        "bench": bench,
        "team_stats": {
            "total_cost": total_cost / 10,  # Convert to millions
            "total_points": total_points,
            "avg_form": round(avg_form, 1),
            "formation": "1-4-3-3",
        }
    }
    
    # Cache for 24 hours (data refreshes daily at 3 AM)
    cache.set(cache_key, response_data, CACHE_TIMEOUT_24H)
    
    return JsonResponse(response_data)


@require_GET
def decision_dashboard(request):
    """Return saved backtest evidence and personalized team decisions."""
    # No default manager: falling back to a fixed ID showed a stranger's team.
    manager_id = request.GET.get("manager_id", "").strip()
    if not manager_id:
        return JsonResponse({"error": "Enter your FPL manager ID to see your team."}, status=400)
    if not manager_id.isdigit():
        return JsonResponse({"error": "manager_id must be numeric."}, status=400)
    risk_profile = request.GET.get("risk_profile", "balanced").lower()
    try:
        payload = build_decision_dashboard(int(manager_id), risk_profile)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    except FileNotFoundError as exc:
        return JsonResponse({"error": str(exc)}, status=404)
    return JsonResponse(payload)


@require_GET
def decision_research_report(request):
    """Serve the locally generated, read-only quantitative research report."""
    report_dir = Path(os.environ.get("FPL_REPORT_DIR", Path(settings.BASE_DIR).parent / "output" / "pdf"))
    report_path = report_dir / "PLAYER_WORKBENCH_REPORT.pdf"
    if not report_path.exists():
        report_path = report_dir / "FPL_RESEARCH_REPORT.pdf"
    if not report_path.exists():
        return JsonResponse({"error": "The research report has not been generated."}, status=404)
    return FileResponse(
        report_path.open("rb"),
        content_type="application/pdf",
        as_attachment=False,
        filename="FPL_RESEARCH_REPORT.pdf",
    )


def _player_analysis_parameters(request) -> tuple[list[int], int | None, int]:
    raw_ids = request.GET.get("player_ids") or request.GET.get("player_id") or ""
    try:
        player_ids = [int(value.strip()) for value in raw_ids.split(",") if value.strip()]
    except ValueError as exc:
        raise ValueError("player_ids must be a comma-separated list of numeric FPL IDs.") from exc
    if not 1 <= len(player_ids) <= 8:
        raise ValueError("Select between one and eight player_ids.")
    raw_gameweek = request.GET.get("gameweek")
    try:
        gameweek = int(raw_gameweek) if raw_gameweek else None
        horizon = int(request.GET.get("horizon", "3"))
    except ValueError as exc:
        raise ValueError("gameweek and horizon must be numeric.") from exc
    return player_ids, gameweek, horizon


def _snapshot_freshness(gameweeks: list[int]) -> dict:
    """Whether the saved snapshot's gameweeks have started, so the page can say it is out of date."""
    live_next = _live_next_gameweek()
    return {
        "live_next_gameweek": live_next,
        "is_stale": bool(live_next and gameweeks and live_next > min(gameweeks)),
    }


@require_GET
def player_analysis_catalogue(request):
    """Return the searchable player list available in the latest saved snapshot."""
    try:
        payload = player_catalogue(load_latest_snapshot())
    except FileNotFoundError as exc:
        return JsonResponse({"error": str(exc)}, status=404)
    payload.update(_snapshot_freshness(payload["available_gameweeks"]))
    return JsonResponse(payload)


@require_GET
def player_analysis(request):
    """Calculate transparent player value and risk from the saved snapshot."""
    try:
        player_ids, gameweek, horizon = _player_analysis_parameters(request)
        payload = build_player_analysis(player_ids, gameweek=gameweek, horizon=horizon)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    except FileNotFoundError as exc:
        return JsonResponse({"error": str(exc)}, status=404)
    payload["meta"].update(_snapshot_freshness(payload["meta"].get("gameweeks") or []))
    return JsonResponse(payload)


@require_GET
def player_analysis_report(request):
    """Generate a printable HTML report for selected players."""
    try:
        player_ids, gameweek, horizon = _player_analysis_parameters(request)
        payload = build_player_analysis(player_ids, gameweek=gameweek, horizon=horizon)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    except FileNotFoundError as exc:
        return JsonResponse({"error": str(exc)}, status=404)
    payload["meta"].update(_snapshot_freshness(payload["meta"].get("gameweeks") or []))

    if request.GET.get("format", "html").lower() != "html":
        return JsonResponse({"error": "The report is HTML. Use Print / Save PDF from the report."}, status=400)
    return HttpResponse(render_player_report_html(payload), content_type="text/html; charset=utf-8")


@require_GET
@rate_limit("optimise", 10, 60)
@one_optimiser_at_a_time
def optimize_team(request):
    """
    Multi-GW squad optimization using MILP solver (FPLSolver).

    Accepts: budget (tenths of £m), horizon, availability, manager_id,
    free_transfers, and risk_profile (protect/balanced/chase).
    Returns: JSON with gameweeks array detailing transfers, captain, chips, squad per GW.
    """
    # Keep the optional MILP dependency isolated so non-optimizer endpoints can
    # still run in lightweight local environments. pandas is imported here too:
    # loading it at startup costs every web and worker process ~60 MB.
    import pandas as pd

    try:
        from .fpl_solver import FPLSolver
    except ImportError:
        return JsonResponse(
            {"error": "The optimiser dependency is not installed. Install requirements and retry."},
            status=503,
        )

    # Parse parameters
    try:
        budget = float(request.GET.get("budget", 1000))
        budget = round(budget) if math.isfinite(budget) else 1000
    except (TypeError, ValueError):
        budget = 1000
    # Whole tenths of £m inside a real squad's range. It is part of the cache
    # key, so an open-ended number here meant an open-ended number of solves.
    budget = max(OPTIMISER_MIN_BUDGET, min(budget, OPTIMISER_MAX_BUDGET))
    try:
        horizon = max(1, min(int(request.GET.get("horizon", 1)), 5))
    except (TypeError, ValueError):
        horizon = 1
    try:
        free_transfers = max(0, min(int(request.GET.get("free_transfers", 1)), 5))
    except (TypeError, ValueError):
        free_transfers = 1

    include_unavailable = request.GET.get("include_unavailable", "false").lower() in ("1", "true", "yes")
    manager_id = request.GET.get("manager_id")
    if manager_id and not (manager_id.isascii() and manager_id.isdigit() and len(manager_id) <= 10):
        return JsonResponse({"error": "manager_id must be numeric."}, status=400)
    manager_id = str(int(manager_id)) if manager_id else manager_id  # "007" and "7" are one manager, one cache entry
    risk_profile = request.GET.get("risk_profile", "balanced").lower()
    if risk_profile not in {"protect", "balanced", "chase"}:
        return JsonResponse({"error": "risk_profile must be protect, balanced, or chase."}, status=400)
    allow_wildcard = request.GET.get("allow_wildcard", "false").lower() in ("1", "true", "yes")

    # Get current gameweek
    current_gw = AthleteStat.objects.aggregate(max_gw=Max("game_week"))["max_gw"] or 1
    start_gw = current_gw + 1
    end_gw = start_gw + horizon - 1

    # A solve takes tens of seconds and most of the instance's spare memory, so
    # the same question within half an hour gets the same answer from the cache.
    cache_key = "optimize-team:" + ":".join(str(v) for v in (
        start_gw, manager_id or "-", horizon, free_transfers, budget, risk_profile, allow_wildcard, include_unavailable,
        # a player ruled out since the last solve must not be recommended
        f"a{availability_version()}",
    ))
    cached_payload = cache.get(cache_key)
    if cached_payload is not None:
        return JsonResponse(cached_payload)

    # One solve at a time: two together would not fit in the server's memory.
    # Released by @one_optimiser_at_a_time however this view ends.
    if not acquire_optimiser(request):
        return too_many_requests(OPTIMISER_BUSY, 15)

    # Fetch manager squad if manager_id provided
    manager_player_ids: list[int] | None = None
    manager_bank = 0
    manager_purchase_prices: dict[int, int] = {}
    if manager_id:
        try:
            # The latest gameweek with stats is FPL's current event. (Fetching
            # bootstrap-static here only to read it parsed ~1.8 MB of JSON on the
            # request path, enough to push the 512 MB instance over its limit.)
            event_id = current_gw
            picks = requests.get(
                f"https://fantasy.premierleague.com/api/entry/{manager_id}/event/{event_id}/picks/",
                timeout=10,
            )
            if picks.status_code == 404:
                return JsonResponse({"error": "Manager not found."}, status=404)
            if picks.status_code != 200:
                return JsonResponse({"error": "FPL is busy right now, try again shortly."}, status=503)
            picks_data = picks.json()
            manager_player_ids = [p.get("element") for p in picks_data.get("picks", []) if p.get("element")]
            if not manager_player_ids:
                return JsonResponse({"error": "Unable to load manager squad."}, status=400)
            manager_bank = int(picks_data.get("entry_history", {}).get("bank", 0) or 0)

            transfers_response = requests.get(
                f"https://fantasy.premierleague.com/api/entry/{manager_id}/transfers/",
                timeout=10,
            )
            if transfers_response.ok:
                for transfer in transfers_response.json():
                    player_id = transfer.get("element_in")
                    if player_id in manager_player_ids:
                        manager_purchase_prices[player_id] = int(transfer.get("element_in_cost", 0) or 0)
        except (requests.RequestException, ValueError) as exc:  # ValueError: a body that isn't JSON
            logger.warning("FPL API request failed: %s", exc)
            return JsonResponse({"error": "FPL is busy right now, try again shortly."}, status=503)

    # Build predictions_df: element, event, predicted_points, name, position.
    # Prefer the points forecast (etl.forecast), which trains on four seasons
    # and is backtested; players it has no history for (new signings) take
    # FPL's own expected points. The older stored model is the last resort.
    prediction_rows = _forecast_rows(start_gw, end_gw)
    used_forecast = bool(prediction_rows)
    if not used_forecast:
        prediction_rows = AthletePrediction.objects.filter(
            game_week__gte=start_gw,
            game_week__lte=end_gw,
        ).select_related("athlete").values("athlete_id", "game_week", "predicted_points", "athlete__web_name", "athlete__element_type")

    recent_points: dict[int, list[float]] = defaultdict(list)
    for stat in AthleteStat.objects.filter(
        game_week__gte=max(1, current_gw - 5),
        game_week__lte=current_gw,
    ).values("athlete_id", "total_points"):
        recent_points[stat["athlete_id"]].append(float(stat["total_points"]))

    athlete_risk_lookup = {
        athlete.id: {
            "predicted_variance": max(
                4.0,
                float(pd.Series(recent_points.get(athlete.id, [])).var(ddof=1) or 0.0),
            ),
            # Until deadline-tier projected EO is ingested, current overall
            # ownership is an explicitly-labelled exposure proxy.
            "effective_ownership": float(athlete.selected_by_percent or 0) / 100.0,
        }
        for athlete in Athlete.objects.filter(id__in={row["athlete_id"] for row in prediction_rows})
    }

    predictions_data = []
    for row in prediction_rows:
        risk = athlete_risk_lookup.get(row["athlete_id"], {})
        predictions_data.append({
            "element": row["athlete_id"],
            "event": row["game_week"],
            "predicted_points": float(row["predicted_points"]),
            "name": row["athlete__web_name"],
            "position": POSITION_LABELS.get(row["athlete__element_type"], "UNK"),
            "predicted_variance": risk.get("predicted_variance", 4.0),
            "effective_ownership": risk.get("effective_ownership", 0.0),
        })

    projection_source = "stored_model"
    projection_note = "Stored model projections for each gameweek in the horizon."
    if used_forecast:
        projection_source = "points_forecast"
        projection_note = (
            "AeroFPL points forecast, trained on four seasons and backtested on three. "
            "Only the next gameweek is what the backtest measured; later weeks reuse "
            "today's form with their own fixtures. Players with no FPL history use "
            "FPL's expected points."
        )

    if not predictions_data:
        # No trained-model output for this horizon. Rather than refusing to run
        # or inventing numbers, fall back to the official FPL expected-points
        # figure held flat across the horizon, and say so in the response so
        # the UI can label the result honestly.
        projection_source = "official_ep_next"
        projection_note = (
            "No stored model projections for this horizon, so the solver used the "
            "official FPL expected points for the next gameweek, held flat across "
            "every gameweek in the horizon."
        )
        official_players = Athlete.objects.filter(
            removed=False,
            element_type__in=POSITION_LIMITS.keys(),
        ).exclude(ep_next=None)
        for athlete in official_players:
            variance = max(
                4.0,
                float(pd.Series(recent_points.get(athlete.id, [])).var(ddof=1) or 0.0),
            )
            ownership = float(athlete.selected_by_percent or 0) / 100.0
            for game_week in range(start_gw, end_gw + 1):
                predictions_data.append({
                    "element": athlete.id,
                    "event": game_week,
                    "predicted_points": float(athlete.ep_next),
                    "name": athlete.web_name,
                    "position": POSITION_LABELS.get(athlete.element_type, "UNK"),
                    "predicted_variance": variance,
                    "effective_ownership": ownership,
                })

    predictions_df = pd.DataFrame(predictions_data)
    if len(predictions_df) == 0:
        return JsonResponse(
            {
                "error": (
                    "No projections available for this horizon — neither stored model "
                    "output nor official expected points. Run the ETL, then train the model."
                )
            },
            status=400,
        )

    # Cap the candidate pool. Every eligible player x every gameweek makes a
    # MILP whose CBC child process alone peaked at ~107 MB, which on a 512 MB
    # Render instance is the difference between a result and an OOM restart.
    # Keep the strongest projected players per position plus the manager's own
    # squad, which the transfer constraints need regardless of projection.
    mean_projection = predictions_df.groupby(["element", "position"])["predicted_points"].mean()
    candidate_ids: set[int] = set(manager_player_ids or [])
    for position, cap in OPTIMIZER_POOL_CAPS.items():
        ranked = mean_projection[mean_projection.index.get_level_values("position") == position]
        candidate_ids.update(int(e) for e, _ in ranked.sort_values(ascending=False).index[:cap])
    predictions_df = predictions_df[predictions_df["element"].isin(candidate_ids)]

    # Build gw_data: element, event (=current_gw), position, value, name.
    # Departed players keep stale prices and positions, so exclude them.
    players_qs = Athlete.objects.select_related("team").filter(
        id__in=candidate_ids,
        element_type__in=POSITION_LIMITS.keys(),
        now_cost__gt=0,
        removed=False,
    )

    if not include_unavailable:
        availability = Q(status__in=["a", "d"]) | Q(status__isnull=True)
        if manager_player_ids:
            availability |= Q(id__in=manager_player_ids)
        players_qs = players_qs.filter(availability)

    gw_data_list = []
    athlete_lookup = {}
    for player in players_qs:
        gw_data_list.append({
            "element": player.id,
            "event": current_gw,
            "position": POSITION_LABELS.get(player.element_type, "UNK"),
            "value": player.now_cost,
            "name": player.web_name,
        })
        athlete_lookup[player.id] = {
            "web_name": player.web_name,
            "element_type": player.element_type,
            "now_cost": player.now_cost,
            "team_short_name": player.team.short_name if player.team else None,
            "photo": player.photo,
        }

    gw_data = pd.DataFrame(gw_data_list)
    if len(gw_data) == 0:
        return JsonResponse({"error": "No available players."}, status=400)

    # normalized_data for solver (team data)
    normalized_data_list = []
    for player in players_qs:
        normalized_data_list.append({
            "element": player.id,
            "event": current_gw,
            "player_team_id": player.team.id if player.team else 0,
        })
    normalized_data = pd.DataFrame(normalized_data_list)

    # Instantiate and solve
    try:
        solver = FPLSolver(
            planning_horizon=horizon,
            budget=budget,
            start_gw=start_gw,
            solver_name="CBC",
            risk_profile=risk_profile,
            first_gw_transfer_penalty=0,
        )

        solver.load_predictions(predictions_df)
        solver.load_player_data(gw_data, normalized_data, player_subset=None)

        # Set initial squad if manager_id provided
        if manager_player_ids is not None:
            player_market_prices = dict(players_qs.values_list("id", "now_cost"))
            player_start_changes = dict(players_qs.values_list("id", "cost_change_start"))
            selling_prices = {}
            for player_id in manager_player_ids:
                current_price = int(player_market_prices.get(player_id, 0) or 0)
                purchase_price = manager_purchase_prices.get(player_id)
                if not purchase_price:
                    purchase_price = current_price - int(player_start_changes.get(player_id, 0) or 0)
                if current_price >= purchase_price:
                    selling_prices[player_id] = purchase_price + (current_price - purchase_price) // 2
                else:
                    selling_prices[player_id] = current_price
            solver.set_initial_squad(
                manager_player_ids,
                available_transfers=free_transfers,
                bank=manager_bank,
                selling_prices=selling_prices,
            )
            if not allow_wildcard:
                solver.set_chip_state(wildcard_first_half=1, wildcard_second_half=1)

        # Build MILP model
        solver.build_model()

        # Solve with 30s time limit
        solved = solver.solve(time_limit=30)
        if not solved:
            return JsonResponse({"error": "Solver could not find a feasible solution."}, status=400)
        # False when the time limit stopped the search on a good, legal plan
        # before CBC could prove nothing better exists.
        solver_proven_best = solver.proven_optimal

        # Extract solution
        solution = solver.extract_solution()
        objective_value = solution["objective_value"]
        squads = solution["squads"]  # {gw: [player_ids]}
        lineups = solution["lineups"]  # {gw: {"starters": [...], "bench": [...]}}
        captains = solution["captains"]  # {gw: player_id}
        transfers = solution["transfers"]  # {gw: {...}}
        chips = solution["chips"]
        bank_by_gw = solution["bank"]

    except Exception:
        return _server_error("optimise_team")

    # Build response: gameweeks array
    gameweeks_response = []
    for gw in range(1, horizon + 1):
        actual_gw = start_gw + gw - 1
        squad_ids = squads.get(gw, [])
        lineup = lineups.get(gw, {"starters": [], "bench": []})
        captain_id = captains.get(gw)
        transfer_info = transfers.get(gw, {})

        # Build player responses for transfers and squad
        def player_response(player_id):
            meta = athlete_lookup.get(player_id, {})
            pred_points = 0.0
            if not predictions_df.empty:
                player_pred = predictions_df[
                    (predictions_df['element'] == player_id) &
                    (predictions_df['event'] == actual_gw)
                ]['predicted_points'].values
                if len(player_pred) > 0:
                    pred_points = float(player_pred[0])
            return {
                "id": player_id,
                "web_name": meta.get("web_name", "Unknown"),
                "position": POSITION_LABELS.get(meta.get("element_type"), "UNK"),
                "now_cost": meta.get("now_cost", 0),
                "predicted_points": round(pred_points, 2),
                "predicted_sd": round(math.sqrt(float(
                    predictions_df.loc[
                        (predictions_df["element"] == player_id)
                        & (predictions_df["event"] == actual_gw),
                        "predicted_variance",
                    ].iloc[0]
                )), 2) if not predictions_df.loc[
                    (predictions_df["element"] == player_id)
                    & (predictions_df["event"] == actual_gw)
                ].empty else 0.0,
                "ownership_proxy": round(float(
                    predictions_df.loc[
                        (predictions_df["element"] == player_id)
                        & (predictions_df["event"] == actual_gw),
                        "effective_ownership",
                    ].iloc[0]
                ), 3) if not predictions_df.loc[
                    (predictions_df["element"] == player_id)
                    & (predictions_df["event"] == actual_gw)
                ].empty else 0.0,
                "image_url": _player_image(meta.get("photo")),
            }

        # Extract transfers
        transfers_in_ids = transfer_info.get("in", [])
        transfers_out_ids = transfer_info.get("out", [])
        transfers_in = [player_response(pid) for pid in transfers_in_ids]
        transfers_out = [player_response(pid) for pid in transfers_out_ids]
        free_transfers_used = transfer_info.get("free_transfers", 0)
        paid_transfers = transfer_info.get("paid_transfers", 0)

        # Build squad grid
        starters = [player_response(pid) for pid in lineup.get("starters", [])]
        bench = [player_response(pid) for pid in lineup.get("bench", [])]

        # Captain
        captain_resp = None
        if captain_id:
            captain_resp = {
                "id": captain_id,
                "web_name": athlete_lookup.get(captain_id, {}).get("web_name", "Unknown"),
            }

        # Compute GW stats - sum predicted points from starters
        captain_extra = next(
            (p["predicted_points"] for p in starters if p["id"] == captain_id),
            0.0,
        )
        gw_total_xpts = sum(p["predicted_points"] for p in starters) + captain_extra - 4 * paid_transfers

        gameweeks_response.append({
            "gameweek": actual_gw,
            "chips": chips.get(gw, []),
            "transfers": {
                "in": transfers_in,
                "out": transfers_out,
                "count": len(transfers_in),
                "free_transfers": free_transfers_used,
                "paid_transfers": paid_transfers,
            },
            "squad": {
                "starters": starters,
                "bench": bench,
            },
            "captain": captain_resp,
            "total_predicted_points": gw_total_xpts,
            "bank": bank_by_gw.get(gw, 0.0),
        })

    payload = {
        "meta": {
            "budget": budget,
            "start_gameweek": start_gw,
            "end_gameweek": end_gw,
            "horizon": horizon,
            "objective_value": round(objective_value, 2),
            "solver": "MILP/CBC",
            "risk_profile": risk_profile,
            "personalized": manager_player_ids is not None,
            "manager_id": int(manager_id) if manager_id else None,
            "ownership_basis": "current overall ownership proxy",
            "projection_source": projection_source,
            "projection_note": projection_note,
            "candidate_pool_size": len(candidate_ids),
            "proven_best": solver_proven_best,
        },
        "gameweeks": gameweeks_response,
    }
    cache.set(cache_key, payload, 30 * 60)
    return JsonResponse(payload)


# ============================================================================
# SofaSport API Endpoints
# ============================================================================

@require_GET
def player_radar_attributes(request, player_id: int):
    """
    Get player attribute ratings for radar chart visualization.
    
    Returns:
        {
            "player_id": 123,
            "player_name": "Salah",
            "position": "F",
            "attributes": {
                "attacking": 71,
                "technical": 64,
                "tactical": 46,
                "defending": 33,
                "creativity": 69
            },
            "is_average": false,
            "year_shift": 0
        }
    """
    from .models import SofasportPlayerAttributes
    
    cache_key = f"radar_attributes_{player_id}"
    cached_data = cache.get(cache_key)
    if cached_data:
        return JsonResponse(cached_data)
    
    try:
        # Try to get current season attributes first
        attrs = SofasportPlayerAttributes.objects.filter(
            athlete_id=player_id,
            year_shift=0,
            is_average=False
        ).select_related('athlete').first()
        
        # Fallback to career average
        if not attrs:
            attrs = SofasportPlayerAttributes.objects.filter(
                athlete_id=player_id,
                is_average=True
            ).select_related('athlete').first()
        
        if not attrs:
            return JsonResponse({"error": "No radar attributes found for this player"}, status=404)
        
        data = {
            "player_id": player_id,
            "player_name": attrs.athlete.web_name,
            "full_name": f"{attrs.athlete.first_name} {attrs.athlete.second_name}",
            "position": attrs.position,
            "attributes": {
                "attacking": attrs.attacking,
                "technical": attrs.technical,
                "tactical": attrs.tactical,
                "defending": attrs.defending,
                "creativity": attrs.creativity
            },
            "is_average": attrs.is_average,
            "year_shift": attrs.year_shift
        }
        
        # Cache for 24 hours
        cache.set(cache_key, data, CACHE_TIMEOUT_24H)
        
        return JsonResponse(data)
        
    except Exception:
        return _server_error("player_radar_attributes")


@require_GET
def player_season_stats(request, player_id: int):
    """
    Get aggregated season statistics for a player.
    
    Returns comprehensive season stats including rating, goals, assists, etc.
    """
    from .models import SofasportPlayerSeasonStats
    
    cache_key = f"season_stats_{player_id}"
    cached_data = cache.get(cache_key)
    if cached_data:
        return JsonResponse(cached_data)
    
    try:
        stats = SofasportPlayerSeasonStats.objects.filter(
            athlete_id=player_id,
            display_stats=True
        ).select_related('athlete', 'team').first()
        
        if not stats:
            return JsonResponse({"error": "No season stats found for this player"}, status=404)
        
        data = {
            "player_id": player_id,
            "player_name": stats.athlete.web_name,
            "team": stats.team.name if stats.team else None,
            "season_id": stats.season_id,
            "category": stats.category,
            
            # Core stats
            "rating": float(stats.rating) if stats.rating else None,
            "minutes_played": stats.minutes_played,
            "appearances": stats.appearances,
            
            # Attacking
            "goals": stats.goals,
            "assists": stats.assists,
            "expected_assists": float(stats.expected_assists) if stats.expected_assists else None,
            "shots": stats.shots,
            "big_chances": stats.big_chances,
            
            # Passing
            "accurate_passes": stats.accurate_passes,
            "total_passes": stats.total_passes,
            "pass_percentage": float(stats.pass_percentage) if stats.pass_percentage else None,
            "key_passes": stats.key_passes,
            "accurate_long_balls": stats.accurate_long_balls,
            "accurate_long_balls_percentage": float(stats.accurate_long_balls_percentage) if stats.accurate_long_balls_percentage else None,
            
            # Defensive
            "tackles": stats.tackles,
            "interceptions": stats.interceptions,
            "clearances": stats.clearances,
            
            # Duels
            "total_duels_won": stats.total_duels_won,
            "total_duels_won_percentage": float(stats.total_duels_won_percentage) if stats.total_duels_won_percentage else None,
            "aerial_duels_won": stats.aerial_duels_won,
            "ground_duels_won": stats.ground_duels_won,
            
            # Discipline
            "yellow_cards": stats.yellow_cards,
            "red_cards": stats.red_cards,
            "fouls": stats.fouls,
            "was_fouled": stats.was_fouled,
            
            # Goalkeeper
            "saves": stats.saves,
            "saves_percentage": float(stats.saves_percentage) if stats.saves_percentage else None,
            "clean_sheets": stats.clean_sheets,
            "goals_conceded": stats.goals_conceded,
            
            # Full statistics object
            "all_stats": stats.statistics
        }
        
        # Cache for 24 hours
        cache.set(cache_key, data, CACHE_TIMEOUT_24H)
        
        return JsonResponse(data)
        
    except Exception:
        return _server_error("player_season_stats")


@require_GET
def player_heatmap(request, player_id: int, gameweek: int):
    """
    Get player heatmap coordinates for a specific gameweek.
    
    Returns:
        {
            "player_id": 123,
            "player_name": "Salah",
            "gameweek": 3,
            "coordinates": [{x: 45, y: 50}, {x: 46, y: 50}, ...],
            "point_count": 52
        }
    """
    from .models import SofasportHeatmap
    
    cache_key = f"heatmap_{player_id}_gw{gameweek}"
    cached_data = cache.get(cache_key)
    if cached_data:
        return JsonResponse(cached_data)
    
    try:
        heatmap = SofasportHeatmap.objects.filter(
            athlete_id=player_id,
            fixture__fixture__event=gameweek
        ).select_related('athlete', 'fixture__fixture').first()
        
        if not heatmap:
            return JsonResponse({"error": "No heatmap data found for this player/gameweek"}, status=404)
        
        data = {
            "player_id": player_id,
            "player_name": heatmap.athlete.web_name,
            "gameweek": gameweek,
            "coordinates": heatmap.coordinates,
            "point_count": heatmap.point_count
        }
        
        # Cache for 24 hours
        cache.set(cache_key, data, CACHE_TIMEOUT_24H)
        
        return JsonResponse(data)
        
    except Exception:
        return _server_error("player_heatmap")


@require_GET
def player_match_stats(request, player_id: int, gameweek: int):
    """
    Get detailed per-match statistics for a player in a specific gameweek.
    
    Returns lineup data with embedded statistics JSONField.
    """
    from .models import SofasportLineup
    
    cache_key = f"match_stats_{player_id}_gw{gameweek}"
    cached_data = cache.get(cache_key)
    if cached_data:
        return JsonResponse(cached_data)
    
    try:
        lineup = SofasportLineup.objects.filter(
            athlete_id=player_id,
            fixture__fixture__event=gameweek
        ).select_related('athlete', 'team', 'fixture__fixture').first()
        
        if not lineup:
            return JsonResponse({"error": "No match stats found for this player/gameweek"}, status=404)
        
        data = {
            "player_id": player_id,
            "player_name": lineup.player_name,
            "gameweek": gameweek,
            "position": lineup.position,
            "shirt_number": lineup.shirt_number,
            "substitute": lineup.substitute,
            "minutes_played": lineup.minutes_played,
            "team": lineup.team.name if lineup.team else None,
            
            # All match statistics (20-60 fields depending on position)
            "statistics": lineup.statistics
        }
        
        # Cache for 24 hours
        cache.set(cache_key, data, CACHE_TIMEOUT_24H)
        
        return JsonResponse(data)
        
    except Exception:
        return _server_error("player_match_stats")


@require_GET
def compare_players_radar(request):
    """
    Compare multiple players' radar attributes.
    
    Query params: player_ids=123,456,789
    
    Returns:
        {
            "players": [
                {
                    "player_id": 123,
                    "player_name": "Salah",
                    "position": "F",
                    "attributes": {...},
                    "is_average": false
                },
                ...
            ]
        }
    """
    from .models import SofasportPlayerAttributes
    
    player_ids_str = request.GET.get('player_ids', '')
    if not player_ids_str:
        return JsonResponse({"error": "player_ids query parameter required"}, status=400)
    
    try:
        player_ids = [int(pid.strip()) for pid in player_ids_str.split(',')]
    except ValueError:
        return JsonResponse({"error": "Invalid player_ids format"}, status=400)
    if len(player_ids) > 10:
        return JsonResponse({"error": "Compare up to 10 players at a time."}, status=400)

    # Not cached: there is no end to the combinations of ids a caller can send,
    # and the answer is a couple of indexed lookups per player.
    try:
        players_data = []
        
        for player_id in player_ids:
            # Try current season first, fallback to career average
            attrs = SofasportPlayerAttributes.objects.filter(
                athlete_id=player_id,
                year_shift=0,
                is_average=False
            ).select_related('athlete').first()
            
            if not attrs:
                attrs = SofasportPlayerAttributes.objects.filter(
                    athlete_id=player_id,
                    is_average=True
                ).select_related('athlete').first()
            
            if attrs:
                players_data.append({
                    "player_id": player_id,
                    "player_name": attrs.athlete.web_name,
                    "full_name": f"{attrs.athlete.first_name} {attrs.athlete.second_name}",
                    "position": attrs.position,
                    "attributes": {
                        "attacking": attrs.attacking,
                        "technical": attrs.technical,
                        "tactical": attrs.tactical,
                        "defending": attrs.defending,
                        "creativity": attrs.creativity
                    },
                    "is_average": attrs.is_average,
                    "year_shift": attrs.year_shift
                })
        
        return JsonResponse({"players": players_data})
        
    except Exception:
        return _server_error("compare_players_radar")


# ============================================================================
# Top 100 Manager API Views
# ============================================================================

@require_GET
def top100_template(request):
    """
    Get the Top 100 template team - most common 22 players among top managers.
    
    Query params:
        - gameweek: Specific gameweek (optional, defaults to latest)
    
    Response:
        {
            "game_week": 15,
            "manager_count": 100,
            "template_squad": [
                {
                    "athlete_id": 123,
                    "web_name": "Salah",
                    "first_name": "Mohamed",
                    "second_name": "Salah",
                    "team_name": "Liverpool",
                    "team_short_name": "LIV",
                    "position": "Midfielder",
                    "element_type": 3,
                    "now_cost": 130,
                    "total_points": 120,
                    "ownership_count": 95,
                    "ownership_percentage": 95.0,
                    "image_url": "https://...",
                    "is_starting": true
                },
                ...
            ],
            "most_captained": [...],
            "chip_usage": {"wildcard": 2, "freehit": 1, ...}
        }
    """
    from .models import Top100Summary
    
    gameweek, error = strict_int_param(request, "gameweek", 1, 38)
    if error:
        return error
    
    cache_key = f"top100_template_{gameweek or 'latest'}"
    cached = cache.get(cache_key)
    if cached:
        return JsonResponse(cached)
    
    try:
        if gameweek:
            summary = Top100Summary.objects.filter(game_week=gameweek).first()
        else:
            summary = Top100Summary.objects.order_by("-game_week").first()
        
        if not summary:
            return JsonResponse({"error": "No Top 100 data available"}, status=404)
        
        # Enrich template squad with athlete details
        template_squad = []
        position_names = {1: "Goalkeeper", 2: "Defender", 3: "Midfielder", 4: "Forward"}
        
        for idx, item in enumerate(summary.template_squad or []):
            athlete_id = item.get("athlete_id")
            athlete = Athlete.objects.select_related("team").filter(id=athlete_id).first()
            
            if athlete:
                template_squad.append({
                    "athlete_id": athlete.id,
                    "web_name": athlete.web_name,
                    "first_name": athlete.first_name,
                    "second_name": athlete.second_name,
                    "team_name": athlete.team.name if athlete.team else None,
                    "team_short_name": athlete.team.short_name if athlete.team else None,
                    "position": position_names.get(athlete.element_type, "Unknown"),
                    "element_type": athlete.element_type,
                    "now_cost": athlete.now_cost,
                    "total_points": athlete.total_points,
                    "form": float(athlete.form) if athlete.form else 0,
                    "ownership_count": item.get("count", 0),
                    "ownership_percentage": item.get("percentage", 0),
                    "image_url": _player_image(athlete.photo),
                    "is_starting": idx < 11,  # First 11 are starters
                })
        
        # Enrich most captained
        most_captained = []
        for item in summary.most_captained or []:
            athlete_id = item.get("athlete_id")
            athlete = Athlete.objects.select_related("team").filter(id=athlete_id).first()
            if athlete:
                most_captained.append({
                    "athlete_id": athlete.id,
                    "web_name": athlete.web_name,
                    "team_short_name": athlete.team.short_name if athlete.team else None,
                    "count": item.get("count", 0),
                    "percentage": item.get("percentage", 0),
                    "image_url": _player_image(athlete.photo),
                })
        
        response_data = {
            "game_week": summary.game_week,
            "manager_count": summary.manager_count,
            "average_points": float(summary.average_points) if summary.average_points else 0,
            "highest_points": summary.highest_points,
            "lowest_points": summary.lowest_points,
            "template_squad": template_squad,
            "most_captained": most_captained,
            "chip_usage": summary.chip_usage or {},
        }
        
        cache.set(cache_key, response_data, CACHE_TIMEOUT_1H)
        return JsonResponse(response_data)
        
    except Exception:
        return _server_error("top100_template")


@require_GET
def best_value_players(request):
    """
    Get best value players: Points per 90 (last 3 GWs) / Cost.
    Excludes injured players.
    
    Response:
        {
            "current_gameweek": 15,
            "goalkeepers": [...],  # 3 players
            "defenders": [...],    # 5 players
            "midfielders": [...],  # 5 players
            "forwards": [...]      # 5 players
        }
    
    Each player object:
        {
            "athlete_id": 123,
            "web_name": "Salah",
            "team_short_name": "LIV",
            "now_cost": 130,
            "now_cost_display": "13.0",
            "value_score": 2.5,
            "points_last_3": 35,
            "minutes_last_3": 270,
            "form": 8.5,
            "image_url": "...",
            "status": "a"
        }
    """
    from django.db.models import Sum
    
    cache_key = f"best_value_players:a{availability_version()}"
    cached = cache.get(cache_key)
    if cached:
        return JsonResponse(cached)
    
    try:
        # Get current gameweek
        current_gw = (
            AthleteStat.objects.aggregate(max_gw=Max("game_week"))["max_gw"] or 0
        )
        
        # Calculate last 3 gameweeks
        gw_range = list(range(max(1, current_gw - 2), current_gw + 1))
        
        # Position limits
        position_limits = {
            1: ("goalkeepers", 3),
            2: ("defenders", 5),
            3: ("midfielders", 5),
            4: ("forwards", 5),
        }
        
        result = {"current_gameweek": current_gw}
        
        for element_type, (key, limit) in position_limits.items():
            # Get athletes of this position who are not injured
            # Status: 'a' = available, 'i' = injured, 'd' = doubtful, 's' = suspended, 'u' = unavailable
            athletes = (
                Athlete.objects.filter(
                    element_type=element_type,
                    status__in=["a", "d"],  # Available or doubtful (not fully injured)
                    now_cost__gt=0,
                )
                .select_related("team")
                .annotate(
                    points_last_3=Coalesce(
                        Sum(
                            "stats__total_points",
                            filter=Q(stats__game_week__in=gw_range)
                        ),
                        Value(0)
                    ),
                    minutes_last_3=Coalesce(
                        Sum(
                            "stats__minutes",
                            filter=Q(stats__game_week__in=gw_range)
                        ),
                        Value(0)
                    ),
                )
                .filter(minutes_last_3__gte=90)  # At least 90 mins in last 3 GWs
            )
            
            # Calculate value score and sort
            player_values = []
            for athlete in athletes:
                minutes = athlete.minutes_last_3 or 0
                points = athlete.points_last_3 or 0
                cost = athlete.now_cost or 1  # Avoid division by zero
                
                # Points per 90 / cost (normalized to per million)
                if minutes > 0:
                    points_per_90 = (points / minutes) * 90
                    value_score = points_per_90 / (cost / 10)  # cost is in tenths
                else:
                    value_score = 0
                
                player_values.append({
                    "athlete_id": athlete.id,
                    "web_name": athlete.web_name,
                    "first_name": athlete.first_name,
                    "second_name": athlete.second_name,
                    "team_short_name": athlete.team.short_name if athlete.team else None,
                    "now_cost": athlete.now_cost,
                    "now_cost_display": f"{athlete.now_cost / 10:.1f}",
                    "value_score": round(value_score, 2),
                    "points_last_3": points,
                    "minutes_last_3": minutes,
                    "form": float(athlete.form) if athlete.form else 0,
                    "total_points": athlete.total_points,
                    "image_url": _player_image(athlete.photo),
                    "status": athlete.status,
                })
            
            # Sort by value score and take top N
            player_values.sort(key=lambda x: x["value_score"], reverse=True)
            result[key] = player_values[:limit]
        
        cache.set(cache_key, result, CACHE_TIMEOUT_1H)
        return JsonResponse(result)
        
    except Exception:
        return _server_error("best_value_players")


@require_GET
@rate_limit("top100-chart", 60, 60)  # with ?entry_id= it reads that manager's history from FPL
def top100_points_chart(request):
    """
    Get points history for chart comparing:
    - Template team (most common starting 11 among top 100)
    - Average points of top 100 managers
    - Optionally: User's team points
    
    Query params:
        - start_gw: Starting gameweek (default: 1)
        - end_gw: Ending gameweek (optional)
        - entry_id: User's FPL entry ID for overlay (optional)
    
    Response:
        {
            "chart_data": [
                {
                    "game_week": 1,
                    "template_points": 65,
                    "average_points": 58.5,
                    "highest_points": 95,
                    "lowest_points": 32,
                    "user_points": null  // or actual points if entry_id provided
                },
                ...
            ],
            "user_info": null  // or {entry_name, player_name, total_points} if entry_id provided
        }
    """
    from .services.top100_etl import get_template_team_points_history, get_user_team_points_history
    
    start_gw, error = strict_int_param(request, "start_gw", 1, 38, default=1)
    if error:
        return error
    end_gw, error = strict_int_param(request, "end_gw", 1, 38)
    if error:
        return error
    entry_id, error = strict_int_param(request, "entry_id", 1, MAX_FPL_ENTRY_ID, message="entry_id must be an FPL manager ID.")
    if error:
        return error

    # The top-100 series is cached for an hour (at most 38 x 38 windows). A
    # manager's own line is kept ten minutes, and only when FPL knows the
    # manager: an hour-long entry for every number anyone sent had no limit.
    cache_key = f"top100_chart_{start_gw}_{end_gw}:v2"

    try:
        # Get template team history
        chart_data = cache.get(cache_key)
        if chart_data is None:
            chart_data = get_template_team_points_history(start_gw, end_gw)
            cache.set(cache_key, chart_data, CACHE_TIMEOUT_1H)

        user_info = None
        
        # Add user data if entry_id provided
        if entry_id:
            user_key = f"top100_chart_user:{entry_id}:v1"
            season_history = cache.get(user_key)
            if season_history is None:
                season_history = get_user_team_points_history(entry_id)
                if season_history:
                    cache.set(user_key, season_history, 10 * 60)
            user_history = [h for h in season_history if h["game_week"] >= start_gw and (not end_gw or h["game_week"] <= end_gw)]
            
            # Merge user data into chart_data
            user_points_map = {h["game_week"]: h for h in user_history}
            
            for item in chart_data:
                gw = item["game_week"]
                user_gw = user_points_map.get(gw)
                item["user_points"] = user_gw["points"] if user_gw else None
            
            # Get user info
            from .services.fpl_client import FPLClient
            with FPLClient() as client:
                try:
                    info = client.get_manager_info(entry_id)
                    user_info = {
                        "entry_id": entry_id,
                        "entry_name": info.get("name"),
                        "player_name": f"{info.get('player_first_name', '')} {info.get('player_last_name', '')}".strip(),
                        "total_points": info.get("summary_overall_points"),
                        "overall_rank": info.get("summary_overall_rank"),
                    }
                except Exception:
                    pass
        else:
            # Add null user_points to all entries
            for item in chart_data:
                item["user_points"] = None
        
        return JsonResponse({"chart_data": chart_data, "user_info": user_info})
        
    except Exception:
        return _server_error("top100_points_chart")


@require_GET
def top100_transfers(request):
    """
    Get transfer trends among top 100 managers.
    
    Query params:
        - gameweek: Specific gameweek (optional, defaults to latest)
    
    Response:
        {
            "game_week": 15,
            "transfers_in": [
                {
                    "athlete_id": 123,
                    "web_name": "Salah",
                    "team_short_name": "LIV",
                    "count": 45,
                    "now_cost": 130,
                    "image_url": "..."
                },
                ...
            ],
            "transfers_out": [...]
        }
    """
    from .models import Top100Summary
    
    gameweek, error = strict_int_param(request, "gameweek", 1, 38)
    if error:
        return error
    
    cache_key = f"top100_transfers_{gameweek or 'latest'}"
    cached = cache.get(cache_key)
    if cached:
        return JsonResponse(cached)
    
    try:
        if gameweek:
            summary = Top100Summary.objects.filter(game_week=gameweek).first()
        else:
            summary = Top100Summary.objects.order_by("-game_week").first()
        
        if not summary:
            return JsonResponse({"error": "No Top 100 data available"}, status=404)
        
        def enrich_transfers(items):
            result = []
            for item in items or []:
                athlete_id = item.get("athlete_id")
                athlete = Athlete.objects.select_related("team").filter(id=athlete_id).first()
                if athlete:
                    result.append({
                        "athlete_id": athlete.id,
                        "web_name": athlete.web_name,
                        "team_short_name": athlete.team.short_name if athlete.team else None,
                        "count": item.get("count", 0),
                        "now_cost": athlete.now_cost,
                        "now_cost_display": f"{athlete.now_cost / 10:.1f}",
                        "total_points": athlete.total_points,
                        "image_url": _player_image(athlete.photo),
                    })
            return result
        
        response_data = {
            "game_week": summary.game_week,
            "transfers_in": enrich_transfers(summary.most_transferred_in),
            "transfers_out": enrich_transfers(summary.most_transferred_out),
        }
        
        cache.set(cache_key, response_data, CACHE_TIMEOUT_1H)
        return JsonResponse(response_data)
        
    except Exception:
        return _server_error("top100_transfers")


@require_GET
def top100_differentials(request):
    """
    Get differential picks - players owned by <15% of top 100 but with good points.
    These are the "hidden gems" that elite managers are using.
    
    Query params:
        - gameweek: Specific gameweek (optional, defaults to latest)
        - max_ownership: Maximum ownership percentage (default: 15)
    
    Response:
        {
            "game_week": 15,
            "differentials": [
                {
                    "athlete_id": 123,
                    "web_name": "Palmer",
                    "team_short_name": "CHE",
                    "ownership_percentage": 8.5,
                    "total_points": 85,
                    "form": 7.2,
                    "image_url": "..."
                },
                ...
            ]
        }
    """
    from .models import Top100Summary
    
    gameweek, error = strict_int_param(request, "gameweek", 1, 38)
    if error:
        return error
    max_ownership = float_param(request, "max_ownership", 15.0, 0.0, 100.0)

    # One cached list per gameweek, filtered per request: keying the cache on
    # the ownership figure itself allowed a new key for every decimal sent.
    cache_key = f"top100_differentials_{gameweek or 'latest'}:v2"

    def respond(cached):
        picks = [d for d in cached["differentials"] if d["ownership_percentage"] <= max_ownership]
        return JsonResponse({
            "game_week": cached["game_week"],
            "max_ownership": max_ownership,
            "differentials": picks[:15],  # Top 15 differentials
        })

    try:
        cached = cache.get(cache_key)
        if cached:
            return respond(cached)

        if gameweek:
            summary = Top100Summary.objects.filter(game_week=gameweek).first()
        else:
            summary = Top100Summary.objects.order_by("-game_week").first()
        
        if not summary:
            return JsonResponse({"error": "No Top 100 data available"}, status=404)
        
        # Every selected player with his ownership; the cut-off is applied in respond().
        differentials = []
        squad = summary.template_squad or []
        athletes = Athlete.objects.select_related("team").in_bulk([item.get("athlete_id") for item in squad if item.get("athlete_id")])
        for item in squad:
            ownership = item.get("percentage", 0)
            if ownership > 0:
                athlete = athletes.get(item.get("athlete_id"))
                if athlete:
                    differentials.append({
                        "athlete_id": athlete.id,
                        "web_name": athlete.web_name,
                        "first_name": athlete.first_name,
                        "second_name": athlete.second_name,
                        "team_short_name": athlete.team.short_name if athlete.team else None,
                        "position": {1: "GK", 2: "DEF", 3: "MID", 4: "FWD"}.get(athlete.element_type, "?"),
                        "ownership_percentage": ownership,
                        "ownership_count": item.get("count", 0),
                        "total_points": athlete.total_points,
                        "now_cost": athlete.now_cost,
                        "now_cost_display": f"{athlete.now_cost / 10:.1f}",
                        "form": float(athlete.form) if athlete.form else 0,
                        "image_url": _player_image(athlete.photo),
                    })
        
        # Sort by total points descending
        differentials.sort(key=lambda x: x["total_points"], reverse=True)
        
        response_data = {"game_week": summary.game_week, "differentials": differentials}
        cache.set(cache_key, response_data, CACHE_TIMEOUT_1H)
        return respond(response_data)
        
    except Exception:
        return _server_error("top100_differentials")


@require_GET
def player_recent_matches(request, player_id: int):
    """
    Get recent matches for a player including European competitions.
    
    Queries stored SofasportLineup and SofasportFixture data for the player's
    recent fixtures across all competitions (Premier League, UCL, Europa, cups, etc.)
    
    Query params:
        - limit: Number of matches to return (default: 10)
        - exclude_pl: If 'true', exclude Premier League matches (default: false)
    
    Returns:
        {
            "player_id": 123,
            "player_name": "Salah",
            "matches": [
                {
                    "event_id": "12345678",
                    "date": "2025-12-10T20:00:00Z",
                    "competition": "UEFA Champions League",
                    "competition_short": "UCL",
                    "home_team": "Liverpool",
                    "away_team": "Real Madrid",
                    "home_score": 2,
                    "away_score": 1,
                    "was_home": true,
                    "minutes_played": 90,
                    "goals": 1,
                    "assists": 0,
                    "yellow_cards": 0,
                    "red_cards": 0,
                    "rating": 7.8
                },
                ...
            ]
        }
    """
    from .models import Athlete, SofasportLineup, SofasportFixture
    
    # The newest RECENT_MATCHES_MAX games are cached once per player and cut to
    # the limit asked for (the cache used to keep whichever limit came first).
    limit = int_param(request, "limit", 10, 1, RECENT_MATCHES_MAX)
    cache_key = f"player_recent_matches_{player_id}:v2"
    exclude_pl = request.GET.get("exclude_pl", "false").lower() == "true"
    if exclude_pl:
        cache_key += "_no_pl"

    def respond(cached):
        matches = cached["matches"][:limit]
        return JsonResponse({**cached, "matches": matches, "total_count": len(matches)})

    cached_data = cache.get(cache_key)
    if cached_data:
        return respond(cached_data)

    try:
        # Get the athlete
        try:
            athlete = Athlete.objects.get(id=player_id)
            player_name = athlete.web_name
        except Athlete.DoesNotExist:
            return JsonResponse({
                "player_id": player_id,
                "player_name": None,
                "matches": [],
                "error": "Player not found"
            }, status=404)
        
        # Query lineups for this player joined with fixtures
        lineups_query = SofasportLineup.objects.filter(
            athlete=athlete
        ).select_related('fixture').order_by('-fixture__kickoff_time')
        
        # Optionally exclude Premier League matches
        if exclude_pl:
            lineups_query = lineups_query.exclude(fixture__competition='PL')
        
        lineups = lineups_query[:RECENT_MATCHES_MAX]
        
        # Competition display names
        competition_names = {
            'PL': 'Premier League',
            'UCL': 'UEFA Champions League',
            'UEL': 'UEFA Europa League',
            'UECL': 'Conference League',
            'FAC': 'FA Cup',
            'EFL': 'EFL Cup',
            'OTHER': 'Other',
        }
        
        matches = []
        for lineup in lineups:
            fixture = lineup.fixture
            if not fixture:
                continue
            
            # Extract stats from lineup statistics JSON
            stats = lineup.statistics or {}
            
            # Determine team names
            home_team = fixture.home_team_name or (fixture.home_team.name if fixture.home_team else "Unknown")
            away_team = fixture.away_team_name or (fixture.away_team.name if fixture.away_team else "Unknown")
            
            # Determine if player was on home or away team
            was_home = False
            if athlete.team:
                was_home = (fixture.home_team == athlete.team)
            
            matches.append({
                "event_id": str(fixture.sofasport_event_id),
                "date": fixture.kickoff_time.isoformat() if fixture.kickoff_time else None,
                "competition": competition_names.get(fixture.competition, fixture.competition_name or fixture.competition),
                "competition_short": fixture.competition,
                "home_team": home_team,
                "home_team_id": fixture.sofasport_home_team_id,
                "away_team": away_team,
                "away_team_id": fixture.sofasport_away_team_id,
                "home_score": fixture.home_score_current,
                "away_score": fixture.away_score_current,
                "was_home": was_home,
                "minutes_played": lineup.minutes_played if lineup.minutes_played is not None else stats.get("minutesPlayed", 0),
                "goals": stats.get("goals", 0),
                "assists": stats.get("goalAssist", 0) or stats.get("assists", 0),
                "yellow_cards": stats.get("yellowCards", 0),
                "red_cards": stats.get("redCards", 0),
                "rating": round(stats.get("rating", 0), 1) if stats.get("rating") else None,
            })
        
        # Get sofasport_id from mapping for reference
        sofasport_id = None
        try:
            import json
            from pathlib import Path
            mapping_path = Path(__file__).parent.parent / "sofa_sport" / "mappings" / "player_mapping.json"
            if mapping_path.exists():
                with open(mapping_path) as f:
                    player_mapping = json.load(f)
                for sofa_id, mapping in player_mapping.items():
                    if mapping.get("fpl_id") == player_id:
                        sofasport_id = sofa_id
                        break
        except Exception:
            pass
        
        response_data = {
            "player_id": player_id,
            "sofasport_id": sofasport_id,
            "player_name": player_name,
            "matches": matches,
            "total_count": len(matches),
        }
        
        # Cache for 1 hour
        cache.set(cache_key, response_data, CACHE_TIMEOUT_1H)
        return respond(response_data)
        
    except Exception:
        return _server_error("player_recent_matches")


@require_GET
def upcoming_fixtures_with_odds(request):
    """
    Get upcoming fixtures across all competitions with betting odds.
    Returns chronological list of fixtures with odds and movement arrows.
    
    Query params:
        - days: Number of days ahead (default: 7)
        - competitions: Comma-separated list (e.g., "PL,UCL,UEL") or "all" (default: all)
    
    Returns:
        {
            "fixtures": [
                {
                    "event_id": "12345678",
                    "competition": "UCL",
                    "competition_name": "UEFA Champions League",
                    "kickoff_time": "2025-12-18T20:00:00Z",
                    "home_team": "Man City",
                    "away_team": "Bayern Munich",
                    "home_team_id": 43,
                    "away_team_id": null,
                    "odds": {
                        "home": 1.45,
                        "draw": 4.30,
                        "away": 5.20,
                        "home_movement": "↓",
                        "draw_movement": null,
                        "away_movement": "↑"
                    }
                },
                ...
            ],
            "total_count": 42
        }
    """
    from .models import SofasportFixture, FixtureOdds
    from datetime import timedelta
    
    # Parse query params. The cache key is built from the cleaned values, never
    # from the raw query string (which let any extra parameter make a new key).
    days = int_param(request, "days", 7, 1, 60)
    known = {code for code, _ in SofasportFixture.COMPETITION_CHOICES}
    competitions_param = request.GET.get("competitions", "all").upper()
    if competitions_param != "ALL":
        competitions_param = ",".join(sorted({c.strip() for c in competitions_param.split(",")} & known))

    cache_key = f"upcoming_fixtures_odds:{days}:{competitions_param}:v2"
    cached_data = cache.get(cache_key)
    if cached_data:
        return JsonResponse(cached_data)

    # Get upcoming fixtures
    now = timezone.now()
    cutoff = now + timedelta(days=days)
    
    fixtures_query = SofasportFixture.objects.filter(
        kickoff_time__gte=now,
        kickoff_time__lte=cutoff
    ).select_related('home_team', 'away_team').prefetch_related('odds')
    
    # Filter by competitions if specified
    if competitions_param != "ALL":
        comp_list = [c.strip() for c in competitions_param.split(",")]
        fixtures_query = fixtures_query.filter(competition__in=comp_list)
    
    # Order chronologically
    fixtures = fixtures_query.order_by('kickoff_time')
    
    # Build response
    fixtures_data = []
    for fixture in fixtures:
        # Get team names
        home_team = fixture.home_team_name or (fixture.home_team.name if fixture.home_team else "Unknown")
        away_team = fixture.away_team_name or (fixture.away_team.name if fixture.away_team else "Unknown")
        
        # Get odds if available
        odds_data = None
        try:
            odds = fixture.odds
            odds_data = {
                "home": float(odds.home_odds) if odds.home_odds else None,
                "draw": float(odds.draw_odds) if odds.draw_odds else None,
                "away": float(odds.away_odds) if odds.away_odds else None,
                "home_movement": odds.get_home_movement(),
                "draw_movement": odds.get_draw_movement(),
                "away_movement": odds.get_away_movement(),
                "last_updated": odds.last_updated.isoformat() if odds.last_updated else None,
                # Extra markets (not displayed initially but available)
                "over_under": {
                    "line": float(odds.over_under_line) if odds.over_under_line else None,
                    "over": float(odds.over_odds) if odds.over_odds else None,
                    "under": float(odds.under_odds) if odds.under_odds else None,
                } if odds.over_under_line else None,
                "btts": {
                    "yes": float(odds.btts_yes_odds) if odds.btts_yes_odds else None,
                    "no": float(odds.btts_no_odds) if odds.btts_no_odds else None,
                } if odds.btts_yes_odds else None,
            }
        except FixtureOdds.DoesNotExist:
            pass
        
        fixtures_data.append({
            "event_id": str(fixture.sofasport_event_id),
            "competition": fixture.competition,
            "competition_name": fixture.competition_name,
            "kickoff_time": fixture.kickoff_time.isoformat() if fixture.kickoff_time else None,
            "home_team": home_team,
            "away_team": away_team,
            "home_team_id": fixture.home_team_id if fixture.home_team else None,
            "away_team_id": fixture.away_team_id if fixture.away_team else None,
            "home_score": fixture.home_score_current,
            "away_score": fixture.away_score_current,
            "status": fixture.match_status,
            "odds": odds_data,
        })
    
    response_data = {
        "fixtures": fixtures_data,
        "total_count": len(fixtures_data),
        "days_ahead": days,
        "competitions": competitions_param,
    }
    
    # Short cache keeps API reads fast; the underlying odds snapshot updates daily.
    cache.set(cache_key, response_data, 300)
    
    return JsonResponse(response_data)


@require_GET
def chart_lab_players(request):
    """Season totals of every Chart Lab stat for every listed player."""
    return JsonResponse(chart_lab.build_player_totals())


@require_GET
def chart_lab_series(request):
    """Per-gameweek Chart Lab stats for up to six players (``?ids=1,2``)."""
    try:
        ids = [int(value) for value in request.GET.get("ids", "").split(",") if value.strip()]
    except ValueError:
        return JsonResponse({"error": "ids must be comma-separated integers"}, status=400)
    if not ids:
        return JsonResponse({"error": "ids is required"}, status=400)
    return JsonResponse(chart_lab.build_player_series(ids))


@require_GET
def usage_chart(request):
    """Usage rate and creation per player for one season and competition (Chart Lab)."""
    from etl.services.pl_stats_client import COMPETITIONS
    from etl.services.usage import build_payload as build_usage_payload

    competition = request.GET.get("competition", "premier-league")
    if competition not in COMPETITIONS:
        return JsonResponse({"error": f"competition must be one of {sorted(COMPETITIONS)}"}, status=400)
    season, error = _season_param(request, 2025)
    return error or JsonResponse(build_usage_payload(season, competition))


def _season_param(request, default: int):
    # A real year only: every season asked for becomes a cache entry downstream.
    return strict_int_param(request, "season", 2000, 2100, default=default, message=f"season must be a year, e.g. {default}")


@require_GET
def turnover_chart(request):
    """Goalkeeper and defender minutes each club lost since last season (Chart Lab)."""
    from etl.services.squad_changes import current_season, turnover_payload

    season, error = _season_param(request, current_season() or 2025)
    return error or JsonResponse(turnover_payload(season))


@require_GET
def leap_chart(request):
    """Players at the same club two seasons running, with both seasons' profiles (Chart Lab)."""
    from etl.services.squad_changes import current_season, leap_payload

    season, error = _season_param(request, current_season() or 2025)
    return error or JsonResponse(leap_payload(season))


@require_GET
def holdup_chart(request):
    """Lay-offs, aerial duels and fouls won per player (Chart Lab hold-up play)."""
    from etl.services.holdup import build_payload as build_holdup_payload
    from etl.services.pl_stats_client import COMPETITIONS

    competition = request.GET.get("competition", "premier-league")
    if competition not in COMPETITIONS:
        return JsonResponse({"error": f"competition must be one of {sorted(COMPETITIONS)}"}, status=400)
    season, error = _season_param(request, 2025)
    return error or JsonResponse(build_holdup_payload(season, competition))


@require_GET
def clutch_chart(request):
    """League points each player's goals were worth (Chart Lab clutch goals)."""
    from etl.services.clutch import build_payload as build_clutch_payload
    from etl.services.squad_changes import current_season

    season, error = _season_param(request, current_season() or 2025)
    return error or JsonResponse(build_clutch_payload(season))


@require_GET
def price_changes(request):
    """FPL's own price-change tracker for every player, plus the next change times."""
    from etl.services.price_changes import build_payload as build_price_payload

    return JsonResponse(build_price_payload())


@require_GET
def match_page(request, match_id):
    """One match for the Match page: timeline, momentum, lineups, stats, players, context."""
    from etl.services.match_page import build_payload as build_match_payload

    payload = build_match_payload(match_id)
    if payload is None:
        return JsonResponse({"error": "match not found"}, status=404)
    return JsonResponse(payload)


@require_GET
def home_squads(request):
    """Two full squads for the homepage pitch: the Top 100 managers' team and the team of the season."""
    from etl.services.home_squads import build_payload as build_squads_payload

    return JsonResponse(build_squads_payload())


@require_GET
def home_top100_managers(request):
    """Each of the top 100 managers' own squads for the latest gameweek, for stepping through on the homepage."""
    from etl.services.home_squads import build_managers_payload

    return JsonResponse(build_managers_payload())


@require_GET
def match_calendar(request):
    """Every competition's matches for the Premier League clubs, over a window of days."""
    from datetime import date, timedelta

    from etl.services.match_calendar import MAX_DAYS as MAX_CALENDAR_DAYS, build_calendar

    try:
        start = date.fromisoformat(request.GET["start"]) if request.GET.get("start") else timezone.localdate() - timedelta(days=7)
    except ValueError:
        return JsonResponse({"error": "start must be a date, YYYY-MM-DD"}, status=400)
    # Each start date is its own cache entry, so only dates near the data we hold.
    if not 2015 <= start.year <= timezone.localdate().year + 2:
        return JsonResponse({"error": "start is outside the seasons we hold"}, status=400)
    return JsonResponse(build_calendar(start, int_param(request, "days", 35, 1, MAX_CALENDAR_DAYS)))


@require_GET
def team_page(request, team_id):
    """One club's season for the Team page: every match with team stats, table, squad."""
    from etl.services.team_page import build_payload as build_team_payload

    season, error = strict_int_param(request, "season", 2000, 2100, message="season must be a year, e.g. 2025")
    if error:
        return error
    payload = build_team_payload(team_id, season)
    if payload is None:
        return JsonResponse({"error": "team not found"}, status=404)
    return JsonResponse(payload)


@require_GET
def team_list(request):
    """The current Premier League clubs, for the Teams index."""
    from etl.services.team_page import club_list, league_table
    from etl.models import PlMatch

    season = PlMatch.objects.aggregate(s=Max("season"))["s"]
    positions = {r["team"]: r for r in league_table(season)} if season else {}
    clubs = [{**c, **({k: positions[c["id"]][k] for k in ("pos", "p", "w", "d", "l", "gd", "pts")} if c["id"] in positions else {})}
             for c in club_list()]
    return JsonResponse({"season": season, "clubs": sorted(clubs, key=lambda c: c.get("pos") or 99)})


@require_GET
def player_page(request, player_id):
    """One player for the Player page: FPL, every match in every competition, comparisons."""
    from etl.services.player_page import build_payload as build_player_payload

    payload = build_player_payload(player_id)
    if payload is None:
        return JsonResponse({"error": "player not found"}, status=404)
    return JsonResponse(payload)


def _fpl_busy():
    """FPL itself is slow or down: not the visitor's fault, and worth a retry."""
    response = JsonResponse({"error": "FPL is busy right now, try again shortly."}, status=503)
    response["Retry-After"] = "30"
    return response


@require_GET
@planner_limit
def planner(request, manager_id):
    """Transfer planner: the manager's squad, bank, free transfers, chips, fixtures and players."""
    from etl.services.planner import FPLUnavailable, ManagerNotFound, build_payload as build_planner_payload

    try:
        return JsonResponse(build_planner_payload(manager_id))
    except ManagerNotFound:
        return JsonResponse({"error": "We couldn't find that FPL manager ID."}, status=404)
    except FPLUnavailable:
        return _fpl_busy()


@require_GET
@planner_limit
def planner_leagues(request, manager_id):
    """The manager's invitational mini-leagues."""
    from etl.services.planner import FPLUnavailable, ManagerNotFound, manager_leagues

    try:
        return JsonResponse({"leagues": manager_leagues(manager_id)})
    except ManagerNotFound:
        return JsonResponse({"error": "We couldn't find that FPL manager ID."}, status=404)
    except FPLUnavailable:
        return _fpl_busy()


@require_GET
@planner_limit
def planner_league(request, league_id):
    """A mini-league: the top managers' squads and captains against yours."""
    from etl.services.planner import FPLUnavailable, ManagerNotFound, league_view

    manager = request.GET.get("manager", "")
    if not manager.isdigit():
        return JsonResponse({"error": "manager must be an FPL manager ID."}, status=400)
    try:
        return JsonResponse(league_view(league_id, int(manager)))
    except ManagerNotFound:
        return JsonResponse({"error": "We couldn't find that FPL manager ID."}, status=404)
    except FPLUnavailable:
        return _fpl_busy()
    except Exception:  # FPL down or the league is private to us
        return JsonResponse({"error": "That league couldn't be loaded from FPL. Try again in a minute."}, status=502)


@csrf_exempt
@rate_limit("planner-sync", 120, 60)  # reads and saves; a save can follow every edit to a plan
def planner_sync(request, code=None):
    """Plans and the watchlist under a sync code. POST creates a code, GET reads,
    PUT replaces whichever of the two it is sent (so saving one never wipes the other).

    No account and no cookies: the code is the only key, and the data holds no
    personal data (player ids and gameweeks), so CSRF protection adds nothing.
    """
    import json as _json

    from etl.models import PlannerSync
    from etl.services.planner import MAX_SYNC_BYTES, clean_watchlist, new_sync_code

    if request.method in ("POST", "PUT"):
        if len(request.body) > MAX_SYNC_BYTES:
            return JsonResponse({"error": "Those plans are too large to sync."}, status=413)
        try:
            body = _json.loads(request.body or b"{}")
        except ValueError:
            return JsonResponse({"error": "Send the plans as JSON."}, status=400)
        if not isinstance(body, dict):
            return JsonResponse({"error": "Send the plans as JSON."}, status=400)
        manager = body.get("managerId")
        watch = clean_watchlist(body["watchlist"]) if "watchlist" in body else None
        if request.method == "POST" and code is None:
            refused = check_rate_limit(
                request, "planner-sync-create", SYNC_CODES_PER_DAY, 24 * 60 * 60,
                "Too many new sync codes from your network today. Use a code you already have, or try again tomorrow.",
            )
            if refused:
                return refused
            row = PlannerSync.objects.create(code=new_sync_code(), manager_id=manager if isinstance(manager, int) else None,
                                             data=body.get("plans") or {}, watchlist=watch)
            return JsonResponse({"code": row.code, "updatedAt": row.updated_at.isoformat()}, status=201)
        row = PlannerSync.objects.filter(code=code.strip().lower()).first() if code else None
        if row is None:
            return JsonResponse({"error": "No plans under that code."}, status=404)
        if "plans" in body:
            row.data = body.get("plans") or {}
        if watch is not None:
            row.watchlist = watch
        if isinstance(manager, int):
            row.manager_id = manager
        row.save(update_fields=["data", "watchlist", "manager_id", "updated_at"])
        return JsonResponse({"code": row.code, "updatedAt": row.updated_at.isoformat()})
    if request.method == "GET" and code:
        row = PlannerSync.objects.filter(code=code.strip().lower()).first()
        if row is None:
            return JsonResponse({"error": "No plans under that code."}, status=404)
        return JsonResponse({"code": row.code, "managerId": row.manager_id, "plans": row.data, "watchlist": row.watchlist,
                             "updatedAt": row.updated_at.isoformat()})
    return JsonResponse({"error": "Method not allowed."}, status=405)


@require_GET
def defcon(request):
    """Defensive-contribution hit rates for every outfield player this season."""
    from etl.services.defcon import build_payload as build_defcon_payload

    return JsonResponse(build_defcon_payload())


@require_GET
@planner_limit
def rate_my_team(request, manager_id):
    """A squad's projected points over the next gameweeks against the top 100 managers'."""
    from etl.services.planner import FPLUnavailable, ManagerNotFound
    from etl.services.rate_team import build_payload as build_rating

    try:
        return JsonResponse(build_rating(manager_id))
    except ManagerNotFound:
        return JsonResponse({"error": "We couldn't find that FPL manager ID."}, status=404)
    except FPLUnavailable:
        return _fpl_busy()


@require_GET
def watchlist(request):
    """Status, form, projections and fixtures for the watched players (?ids=1,2,3)."""
    from etl.services.watchlist import build_payload as build_watchlist

    try:
        ids = [int(x) for x in request.GET.get("ids", "").split(",") if x.strip()]
    except ValueError:
        return JsonResponse({"error": "ids must be FPL player ids, comma-separated."}, status=400)
    return JsonResponse(build_watchlist(ids))


@require_GET
def match_for_fixture(request, fixture_id):
    """Opta match id for an FPL fixture id, so FPL screens can link to the Match page."""
    from etl.services.match_page import match_for_fixture as resolve

    match_id = resolve(fixture_id)
    if match_id is None:
        return JsonResponse({"error": "no match for that fixture"}, status=404)
    return JsonResponse({"matchId": match_id})


@require_GET
def stats_explorer(request):
    """Raw season counts per competition plus FPL context for the Stats Explorer."""
    season, error = _season_param(request, 2026)
    return error or JsonResponse(build_stats_explorer_payload(season))
