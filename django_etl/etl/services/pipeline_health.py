"""Which scheduled steps last succeeded, and when.

Jobs used to report success whatever happened inside them. Each step that
really succeeds now stamps a row here, and ``/api/health/data/`` compares the
stamps with how often each step is meant to run, so an uptime monitor can tell
when the data has stopped refreshing.
"""
from __future__ import annotations

import logging

from django.utils import timezone

logger = logging.getLogger(__name__)

SUCCESS, ERROR, OTHER = "success", "error", "other"

DAILY = 36  # hours: one missed nightly run is tolerated, two are not
WEEKLY = 8 * 24 + 12

# step -> (hours it may go without a success, the switch that must be on for it to run)
EXPECTED = {
    "run_fpl_etl": (DAILY, None),
    "sync_top100": (DAILY, None),
    "clear_cache": (DAILY, None),
    "populate_predictions": (DAILY, None),
    "sync_match_goals": (DAILY, None),
    "sync_match_details": (DAILY, None),
    # The season sheets are watched one by one: the Champions League sheet can be
    # missing for a season, and that must not hide whether the Premier League ones ran.
    "sync_season_stats.pl_sdp": (DAILY, None),
    "sync_season_stats.pl_classic": (DAILY, None),
    "sync_season_stats.teams": (DAILY, None),
    "run_forecast": (DAILY, None),
    "backtest_price_forecast": (DAILY, None),
    "backtest_fixture_model": (DAILY, None),
    "sync_football_data_odds": (DAILY, None),
    "retrain_prediction_model": (WEEKLY, None),
    "sync_fixture_odds": (DAILY, "odds"),
    "update_fixture_mappings": (DAILY, "sofasport"),
    "update_lineups": (DAILY, "sofasport"),
    "collect_heatmaps": (DAILY, "sofasport"),
    "update_season_stats": (WEEKLY, "sofasport"),
    "update_radar_attributes": (WEEKLY, "sofasport"),
}


def outcomes(result, name=""):
    """Flatten a job's result into ``{step name: success | error | other}``.

    A step is a dict with a ``status``, or the "Error: ..." string the pipeline
    stores when a step raises. A dict without a status is a group of steps: its
    steps are named ``group.step`` and the group itself succeeds only when every
    step in it did. Skipped and merely "started" steps are neither.
    """
    if isinstance(result, dict) and not isinstance(result.get("status"), str):
        found = {}
        for key, value in result.items():
            found.update(outcomes(value, f"{name}.{key}" if name else str(key)))
        if name:
            states = set(found.values())
            found[name] = ERROR if ERROR in states else SUCCESS if states == {SUCCESS} else OTHER
        return found
    if isinstance(result, dict):
        status = result["status"].lower()
        state = SUCCESS if status == "success" else ERROR if status in ("error", "timeout") else OTHER
    elif isinstance(result, str) and result.lower().startswith("error"):
        state = ERROR
    else:
        state = OTHER
    return {name or "result": state}


def record_success(steps, when=None):
    """Stamp each step as having succeeded now. Never raises: a job must not fail on bookkeeping."""
    from etl.models import PipelineStepRun

    when = when or timezone.now()
    for step in steps:
        try:
            PipelineStepRun.objects.update_or_create(step=step, defaults={"last_success_at": when})
        except Exception:
            logger.exception("Could not record the successful run of %s", step)


def report(job_name, result):
    """Record the steps of a finished job that succeeded; return the names of those that failed."""
    grouped = isinstance(result, dict) and not isinstance(result.get("status"), str)
    found = outcomes(result, "" if grouped else job_name)
    record_success(sorted(step for step, state in found.items() if state == SUCCESS))
    failed = [step for step, state in found.items() if state == ERROR]
    # A failed group is reported through the steps inside it.
    return sorted(step for step in failed if not any(other.startswith(step + ".") for other in failed))


def health_payload(now=None):
    """Per expected step: last success, and whether that is older than it should be."""
    from etl import tasks
    from etl.models import PipelineStepRun

    now = now or timezone.now()
    switches = {None: True, "sofasport": tasks.sofasport_enabled(), "odds": tasks.odds_enabled()}
    last = dict(PipelineStepRun.objects.filter(step__in=EXPECTED).values_list("step", "last_success_at"))
    steps = []
    for step, (max_age_hours, switch) in EXPECTED.items():
        succeeded = last.get(step)
        age_hours = round((now - succeeded).total_seconds() / 3600, 1) if succeeded else None
        enabled = switches[switch]
        steps.append({
            "step": step,
            "enabled": enabled,
            "last_success": succeeded.isoformat() if succeeded else None,
            "age_hours": age_hours,
            "max_age_hours": max_age_hours,
            "stale": enabled and (age_hours is None or age_hours > max_age_hours),
        })
    stale = [entry["step"] for entry in steps if entry["stale"]]
    return {"status": "stale" if stale else "ok", "checked_at": now.isoformat(), "stale_steps": stale, "steps": steps}
