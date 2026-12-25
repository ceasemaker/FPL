from __future__ import annotations

import fnmatch
import logging
from datetime import datetime, timedelta, timezone as dt_timezone
from io import StringIO
from unittest import mock

from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, TestCase, override_settings

from .. import tasks
from ..models import Fixture, PipelineStepRun, Team
from ..services import pipeline_health

LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
REDIS = {"default": {"BACKEND": "django.core.cache.backends.redis.RedisCache",
                     "LOCATION": "redis://redis.invalid:6379/0", "KEY_PREFIX": "fpl"}}


class FakeRedis:
    """The few Redis commands the cache clear may use. Keys are bytes, as from real Redis."""

    def __init__(self, keys):
        self.keys = {key.encode(): b"x" for key in keys}

    def scan_iter(self, match=None, count=None):
        return [key for key in list(self.keys) if fnmatch.fnmatchcase(key.decode(), match or "*")]

    def delete(self, *keys):
        return sum(1 for key in keys if self.keys.pop(key, None) is not None)

    def flushdb(self):  # what Django's cache.clear() sends: everything goes, whatever the prefix
        self.keys.clear()
        return True


@override_settings(CACHES=REDIS)
class ClearCacheOnRedisTests(SimpleTestCase):
    def run_clear(self, keys):
        redis = FakeRedis(keys)
        with mock.patch("django.core.cache.backends.redis.RedisCacheClient.get_client", return_value=redis):
            call_command("clear_cache", stdout=StringIO())
        return sorted(key.decode() for key in redis.keys)

    def test_only_cached_api_data_is_removed(self):
        left = self.run_clear([
            "fpl:1:landing-snapshot", "fpl:1:stats-explorer:gw12",
            # Celery's queue, bindings, unacknowledged messages and task results share the database.
            "celery", "_kombu.binding.celery", "unacked", "unacked_index",
            "celery-task-meta-0b0c9c6e", "fplish:1:someone-elses-key",
            # The crash-loop counters are cache entries too, and must survive.
            "fpl:1:task-attempts:run_daily_pipeline:2026-12-25",
        ])
        self.assertEqual(left, [
            "_kombu.binding.celery", "celery", "celery-task-meta-0b0c9c6e",
            "fpl:1:task-attempts:run_daily_pipeline:2026-12-25", "fplish:1:someone-elses-key",
            "unacked", "unacked_index",
        ])

    def test_large_caches_are_cleared_completely(self):
        keys = [f"fpl:1:player:{number}" for number in range(1203)]
        self.assertEqual(self.run_clear(keys + ["celery"]), ["celery"])


@override_settings(CACHES=LOCMEM)
class ClearCacheWithoutRedisTests(SimpleTestCase):
    def test_the_local_memory_cache_is_still_cleared(self):
        cache.set("landing-snapshot", {"a": 1})
        call_command("clear_cache", stdout=StringIO())
        self.assertIsNone(cache.get("landing-snapshot"))


OK = {"status": "success", "output": ""}
BAD = {"status": "error", "output": "boom"}


class OutcomeTests(SimpleTestCase):
    def test_a_pipeline_result_is_read_step_by_step(self):
        result = {
            "run_fpl_etl": OK,
            "update_lineups": {"status": "skipped", "reason": "off"},
            "sync_top100": "Error: database is locked",
            "run_forecast": {"status": "started", "job": "job-1"},
            "sync_season_stats": {"pl_sdp": OK, "teams": BAD, "clear_cache": OK},
        }
        self.assertEqual(pipeline_health.outcomes(result), {
            "run_fpl_etl": "success", "update_lineups": "other", "sync_top100": "error",
            "run_forecast": "other", "sync_season_stats.pl_sdp": "success",
            "sync_season_stats.teams": "error", "sync_season_stats.clear_cache": "success",
            "sync_season_stats": "error",
        })

    def test_a_group_succeeds_only_when_every_step_in_it_did(self):
        self.assertEqual(pipeline_health.outcomes({"g": {"a": OK, "b": OK}})["g"], "success")
        self.assertEqual(pipeline_health.outcomes({"g": {"a": OK, "b": {"status": "skipped"}}})["g"], "other")


@override_settings(CACHES=LOCMEM)
class RunJobTests(TestCase):
    def run_job(self, name, result):
        out = StringIO()
        with mock.patch.dict(tasks.JOBS, {name: lambda: result}), mock.patch.dict("os.environ"):
            call_command("run_job", name, stdout=out)
        return out.getvalue()

    def test_a_failed_step_fails_the_job_and_is_named(self):
        result = {"run_fpl_etl": OK, "sync_top100": BAD, "sync_match_goals": "Error: timed out",
                  "sync_season_stats": {"pl_sdp": OK, "teams": BAD}}
        with self.assertRaises(CommandError) as raised:
            self.run_job("run_daily_pipeline", result)
        self.assertEqual(str(raised.exception),
                         "run_daily_pipeline failed: sync_match_goals, sync_season_stats.teams, sync_top100")
        # The steps that did work are still stamped; the failed ones and the half-failed group are not.
        self.assertEqual(sorted(PipelineStepRun.objects.values_list("step", flat=True)),
                         ["run_fpl_etl", "sync_season_stats.pl_sdp"])

    def test_a_clean_pipeline_passes_and_stamps_its_steps(self):
        result = {"run_fpl_etl": OK, "update_lineups": {"status": "skipped", "reason": "off"},
                  "run_forecast": {"status": "started"}, "sync_season_stats": {"pl_sdp": OK, "teams": OK}}
        self.assertIn("RESULT_JSON", self.run_job("run_daily_pipeline", result))
        self.assertEqual(sorted(PipelineStepRun.objects.values_list("step", flat=True)),
                         ["run_fpl_etl", "sync_season_stats", "sync_season_stats.pl_sdp", "sync_season_stats.teams"])

    def test_a_single_task_job_is_stamped_under_its_own_name_or_fails(self):
        self.run_job("update_lineups", OK)
        self.assertTrue(PipelineStepRun.objects.filter(step="update_lineups").exists())
        with self.assertRaises(CommandError):
            self.run_job("collect_heatmaps", BAD)
        self.assertFalse(PipelineStepRun.objects.filter(step="collect_heatmaps").exists())

    def test_a_later_success_moves_the_stamp_forward(self):
        old = datetime(2026, 12, 1, 3, 30, tzinfo=dt_timezone.utc)
        pipeline_health.record_success(["run_fpl_etl"], when=old)
        self.run_job("run_daily_pipeline", {"run_fpl_etl": OK})
        self.assertGreater(PipelineStepRun.objects.get(step="run_fpl_etl").last_success_at, old)
        self.assertEqual(PipelineStepRun.objects.count(), 1)

    def test_record_step_command_stamps_a_step(self):
        call_command("record_step", "run_forecast", stdout=StringIO())
        self.assertTrue(PipelineStepRun.objects.filter(step="run_forecast").exists())


@override_settings(CACHES=LOCMEM)
class ScheduledTaskFailureTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_a_task_that_runs_here_raises_when_a_step_failed(self):
        with mock.patch.object(tasks, "run_etl_script", return_value={"returncode": 1, "stdout": "", "stderr": "boom"}), \
                mock.patch.dict("os.environ", {"SOFASPORT_ENABLED": "true"}):
            with self.assertRaises(tasks.JobFailed):
                tasks.update_lineups()

    def test_a_task_that_cannot_start_its_job_raises(self):
        env = {"RENDER_API_KEY": "test", "RENDER_SERVICE_ID": "srv-test"}
        with mock.patch.dict("os.environ", env), \
                mock.patch("urllib.request.urlopen", side_effect=OSError("render is down")):
            with self.assertRaises(tasks.JobFailed):
                tasks.run_daily_pipeline()


    def test_the_pre_deadline_refresh_raises_when_it_cannot_start_its_job(self):
        soon = (datetime.now(dt_timezone.utc) + timedelta(hours=5)).isoformat()
        client = mock.MagicMock()
        client.__enter__.return_value.get_bootstrap_static.return_value = {"events": [{"id": 19, "deadline_time": soon}]}
        env = {"RENDER_API_KEY": "test", "RENDER_SERVICE_ID": "srv-test"}
        with mock.patch.dict("os.environ", env), mock.patch("etl.services.fpl_client.FPLClient", return_value=client), \
                mock.patch("urllib.request.urlopen", side_effect=OSError("render is down")):
            with self.assertRaises(tasks.JobFailed):
                tasks.refresh_before_deadline()


NOW = datetime(2026, 12, 25, 12, 0, tzinfo=dt_timezone.utc)


class DataHealthTests(TestCase):
    def get(self, **env):
        switches = {"SOFASPORT_ENABLED": "false", "SOFASCORE_ODDS_ENABLED": "false", **env}
        with mock.patch.dict("os.environ", switches), \
                mock.patch("etl.services.pipeline_health.timezone.now", return_value=NOW):
            response = self.client.get("/api/health/data/")
        return response, {entry["step"]: entry for entry in response.json()["steps"]}

    def stamp_all(self, hours_ago=2):
        pipeline_health.record_success(pipeline_health.EXPECTED, when=NOW - timedelta(hours=hours_ago))

    def test_fresh_steps_report_ok(self):
        self.stamp_all()
        response, steps = self.get(SOFASPORT_ENABLED="true", SOFASCORE_ODDS_ENABLED="true")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")
        self.assertEqual(response.json()["stale_steps"], [])
        self.assertEqual(steps["run_fpl_etl"], {
            "step": "run_fpl_etl", "enabled": True, "last_success": "2026-12-25T10:00:00+00:00",
            "age_hours": 2.0, "max_age_hours": 36, "stale": False,
        })

    def test_a_step_older_than_expected_turns_the_endpoint_red(self):
        self.stamp_all()
        pipeline_health.record_success(["sync_top100"], when=NOW - timedelta(hours=37))
        pipeline_health.record_success(["run_fpl_etl"], when=NOW - timedelta(hours=35))
        response, steps = self.get(SOFASPORT_ENABLED="true", SOFASCORE_ODDS_ENABLED="true")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["status"], "stale")
        self.assertEqual(response.json()["stale_steps"], ["sync_top100"])
        self.assertFalse(steps["run_fpl_etl"]["stale"], "35 hours is inside the 36-hour allowance")
        self.assertEqual(steps["retrain_prediction_model"]["max_age_hours"], 204)

    def test_a_step_that_never_succeeded_is_stale(self):
        response, steps = self.get()
        self.assertEqual(response.status_code, 503)
        self.assertIsNone(steps["run_fpl_etl"]["last_success"])
        self.assertTrue(steps["run_fpl_etl"]["stale"])

    def test_switched_off_steps_do_not_count(self):
        self.stamp_all()
        PipelineStepRun.objects.filter(step__in=["update_lineups", "sync_fixture_odds"]).delete()
        response, steps = self.get()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(steps["update_lineups"]["enabled"], False)
        self.assertEqual(steps["update_lineups"]["stale"], False)
        response, steps = self.get(SOFASPORT_ENABLED="true")
        self.assertEqual(response.json()["stale_steps"], ["update_lineups"])
        self.assertEqual(steps["sync_fixture_odds"]["stale"], False, "odds have their own switch")

    def test_it_is_read_only(self):
        self.assertEqual(self.client.post("/api/health/data/").status_code, 405)

    def test_every_expected_step_is_one_the_pipeline_or_a_job_can_stamp(self):
        # A typo here would be a step that can never go green.
        home = Team.objects.create(id=1, code=3, name="Arsenal", short_name="ARS")
        away = Team.objects.create(id=2, code=7, name="Aston Villa", short_name="AVL")
        Fixture.objects.create(id=1, event=1, team_h=home, team_a=away,
                               kickoff_time=datetime(2026, 8, 15, 14, tzinfo=dt_timezone.utc))
        with mock.patch.object(tasks, "run_manage", return_value=OK), \
                mock.patch.object(tasks, "run_etl_script", return_value={"returncode": 0, "stdout": "", "stderr": ""}), \
                mock.patch.dict("os.environ", {tasks.IN_JOB_ENV: "1", "SOFASPORT_ENABLED": "true",
                                               "SOFASCORE_ODDS_ENABLED": "true", "FORECAST_IN_WORKER": "true"}):
            pipeline_steps = set(pipeline_health.outcomes(tasks.JOBS["run_daily_pipeline"]()))
        chain_steps = {"run_forecast", "backtest_price_forecast", "backtest_fixture_model"}
        for step in chain_steps:
            self.assertIn(f"record_step {step}", tasks.FORECAST_COMMAND)
        self.assertEqual(set(pipeline_health.EXPECTED) - pipeline_steps - chain_steps - set(tasks.JOBS), set())


class SwallowedExceptionViewTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_a_crashing_view_logs_the_error_and_answers_without_its_text(self):
        secret = 'relation "sofasport_player_radar" does not exist at 10.0.0.5'
        with mock.patch("etl.models.SofasportPlayerAttributes.objects") as attributes, \
                self.assertLogs("etl.api_views", level=logging.ERROR) as logs:
            attributes.filter.side_effect = RuntimeError(secret)
            response = self.client.get("/api/sofasport/player/7/radar/")
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), {"error": "Something went wrong on our side. Please try again."})
        self.assertNotIn("sofasport_player_radar", response.content.decode())
        self.assertIn(secret, logs.output[0], "the traceback goes to the log (and to Sentry when it is on)")


    def test_a_failed_fpl_request_does_not_leak_its_text(self):
        import requests

        detail = "HTTPSConnectionPool(host='fantasy.premierleague.com'): Max retries exceeded via proxy 10.0.0.9"
        with mock.patch("etl.fpl_proxy_views.requests.get", side_effect=requests.ConnectionError(detail)), \
                self.assertLogs("etl.fpl_proxy_views", level=logging.WARNING) as logs:
            response = self.client.get("/api/fpl/fixtures/")
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), {"error": "Could not reach the FPL API. Please try again."})
        self.assertIn("10.0.0.9", logs.output[0])


class SentryTests(SimpleTestCase):
    def test_without_a_dsn_sentry_is_never_started(self):
        from fpl_platform.monitoring import init_sentry

        with mock.patch("sentry_sdk.init") as init:
            self.assertFalse(init_sentry(None))
            self.assertFalse(init_sentry(""))
        init.assert_not_called()

    def test_with_a_dsn_it_reports_errors_only_and_no_personal_data(self):
        import sentry_sdk
        from sentry_sdk.integrations.celery import CeleryIntegration
        from sentry_sdk.integrations.django import DjangoIntegration

        from fpl_platform.monitoring import init_sentry

        with mock.patch("sentry_sdk.init") as init:
            self.assertTrue(init_sentry("https://public@sentry.invalid/1"))
        options = init.call_args.kwargs
        self.assertEqual(options["dsn"], "https://public@sentry.invalid/1")
        self.assertIs(options["send_default_pii"], False)
        self.assertEqual(options["traces_sample_rate"], 0.0)
        self.assertEqual({type(i) for i in options["integrations"]}, {DjangoIntegration, CeleryIntegration})
        self.assertFalse(sentry_sdk.get_client().is_active(), "the test run itself never starts Sentry")
