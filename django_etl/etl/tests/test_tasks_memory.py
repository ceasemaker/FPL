from __future__ import annotations

import os
import shlex
import subprocess
import sys
from pathlib import Path
from unittest import mock

from django.core.cache import cache
from django.core.management import load_command_class
from django.test import SimpleTestCase, TestCase, override_settings

from .. import tasks

LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


@override_settings(CACHES=LOCMEM)
class CrashLoopGuardTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_attempts_are_capped_per_key(self):
        self.assertTrue(tasks.claim_attempt("daily:2026-10-20", limit=2))
        self.assertTrue(tasks.claim_attempt("daily:2026-10-20", limit=2))
        self.assertFalse(tasks.claim_attempt("daily:2026-10-20", limit=2))
        self.assertTrue(tasks.claim_attempt("daily:2026-10-21", limit=2))

    def test_pipeline_skips_after_two_attempts_and_runs_steps_in_child_processes(self):
        with mock.patch.object(tasks, "run_manage", return_value={"status": "success", "output": ""}) as manage, \
                mock.patch.object(tasks, "run_etl_script", return_value={"returncode": 0, "stdout": "", "stderr": ""}):
            tasks.run_daily_pipeline()
            tasks.run_daily_pipeline()
            third = tasks.run_daily_pipeline()
        self.assertEqual(third["status"], "skipped")
        commands = [call.args[0] for call in manage.call_args_list]
        self.assertIn("run_fpl_etl", commands)
        self.assertNotIn("run_forecast", commands, "outside a job, forecast training stays off")

    def test_backtest_task_no_longer_runs_in_the_worker(self):
        with mock.patch.object(tasks, "run_manage") as manage:
            self.assertEqual(tasks.backtest_forecast()["status"], "skipped")
        manage.assert_not_called()


@override_settings(CACHES=LOCMEM)
class RenderJobTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_on_render_heavy_tasks_start_a_job_instead_of_running(self):
        env = {"RENDER_API_KEY": "test", "RENDER_SERVICE_ID": "srv-test"}
        with mock.patch.dict("os.environ", env), \
                mock.patch.object(tasks, "start_render_job", return_value={"status": "started", "job": "job-1"}) as start, \
                mock.patch.object(tasks, "run_manage") as manage:
            self.assertEqual(tasks.run_daily_pipeline()["status"], "started")
            tasks.run_daily_pipeline()
            self.assertEqual(tasks.run_daily_pipeline()["status"], "skipped", "two jobs a day at most")
        self.assertEqual([c.args[0] for c in start.call_args_list], ["run_daily_pipeline", "run_daily_pipeline"])
        manage.assert_not_called()

    def test_inside_a_job_the_steps_run_and_the_forecast_gets_its_own_job(self):
        env = {"RENDER_API_KEY": "test", "RENDER_SERVICE_ID": "srv-test", tasks.IN_JOB_ENV: "1"}
        with mock.patch.dict("os.environ", env), \
                mock.patch.object(tasks, "start_render_job", return_value={"status": "started"}) as start, \
                mock.patch.object(tasks, "run_manage", return_value={"status": "success", "output": ""}) as manage, \
                mock.patch.object(tasks, "run_etl_script", return_value={"returncode": 0, "stdout": "", "stderr": ""}):
            tasks.JOBS["run_daily_pipeline"]()
        self.assertIn("run_fpl_etl", [c.args[0] for c in manage.call_args_list])
        self.assertNotIn("run_forecast", [c.args[0] for c in manage.call_args_list])
        start.assert_called_once_with("run_forecast", tasks.FORECAST_COMMAND)

    def test_on_render_without_a_key_heavy_tasks_skip_instead_of_running_in_the_web_instance(self):
        with mock.patch.dict("os.environ", {"RENDER": "true"}), \
                mock.patch.object(tasks, "run_manage") as manage, mock.patch.object(tasks, "run_etl_script") as script:
            os_env = __import__("os").environ
            os_env.pop("RENDER_API_KEY", None)
            self.assertEqual(tasks.run_daily_pipeline()["status"], "skipped")
            self.assertEqual(tasks.run_forecast_task()["status"], "skipped")
        manage.assert_not_called()
        script.assert_not_called()


@override_settings(CACHES=LOCMEM)
class SofaSportSwitchTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_sofasport_tasks_skip_without_starting_a_job_while_switched_off(self):
        env = {"RENDER_API_KEY": "test", "RENDER_SERVICE_ID": "srv-test", "SOFASPORT_ENABLED": "false"}
        with mock.patch.dict("os.environ", env), \
                mock.patch.object(tasks, "start_render_job") as start, \
                mock.patch.object(tasks, "run_etl_script") as script:
            for task in (tasks.update_fixture_mappings, tasks.update_lineups, tasks.collect_heatmaps,
                         tasks.update_season_stats, tasks.update_radar_attributes):
                self.assertEqual(task()["status"], "skipped")
        start.assert_not_called()
        script.assert_not_called()

    def test_pipeline_skips_sofasport_steps_while_switched_off(self):
        env = {tasks.IN_JOB_ENV: "1", "SOFASPORT_ENABLED": "false", "SOFASCORE_ODDS_ENABLED": "false"}
        with mock.patch.dict("os.environ", env), \
                mock.patch.object(tasks, "run_manage", return_value={"status": "success", "output": ""}), \
                mock.patch.object(tasks, "run_etl_script") as script, \
                mock.patch.object(tasks, "start_render_job", return_value={"status": "started"}):
            results = tasks.JOBS["run_daily_pipeline"]()
        script.assert_not_called()
        self.assertEqual(results["update_lineups"]["status"], "skipped")
        self.assertEqual(results["sync_fixture_odds"]["status"], "skipped")


@override_settings(CACHES=LOCMEM)
class OddsSwitchTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_odds_have_their_own_switch(self):
        env = {"RENDER_API_KEY": "test", "RENDER_SERVICE_ID": "srv-test", "SOFASPORT_ENABLED": "false"}
        with mock.patch.dict("os.environ", {**env, "SOFASCORE_ODDS_ENABLED": "false"}), \
                mock.patch.object(tasks, "start_render_job") as start:
            self.assertEqual(tasks.sync_fixture_odds()["status"], "skipped")
        start.assert_not_called()
        with mock.patch.dict("os.environ", {**env, "SOFASCORE_ODDS_ENABLED": "true"}), \
                mock.patch.object(tasks, "start_render_job", return_value={"status": "started"}) as start:
            self.assertEqual(tasks.sync_fixture_odds()["status"], "started", "odds run even with the rest of SofaSport off")
        start.assert_called_once_with("sync_fixture_odds")


class SeasonSheetSyncTests(TestCase):
    def test_refreshes_this_seasons_sheets_then_clears_the_cache(self):
        from datetime import datetime, timezone as dt_timezone

        from ..models import Fixture, Team

        home = Team.objects.create(id=1, code=3, name="Arsenal", short_name="ARS")
        away = Team.objects.create(id=2, code=7, name="Aston Villa", short_name="AVL")
        Fixture.objects.create(id=1, event=1, team_h=home, team_a=away,
                               kickoff_time=datetime(2026, 8, 15, 14, tzinfo=dt_timezone.utc))
        with mock.patch.object(tasks, "run_manage", return_value={"status": "success"}) as manage:
            tasks.sync_season_sheets()
        calls = [c.args for c in manage.call_args_list]
        self.assertIn(("sync_season_stats", "--season", 2026), calls)
        self.assertIn(("sync_season_stats", "--season", 2026, "--source", "classic", "--competition", "champions-league"), calls)
        self.assertIn(("sync_team_season_stats", "--season", 2026), calls)
        self.assertEqual(calls[-1], ("clear_cache",))


class JobCommandTests(SimpleTestCase):
    def test_every_step_of_the_forecast_jobs_parses_with_its_own_command(self):
        # "--sync" was once appended to the whole chain and landed on backtest_fixture_model,
        # failing the pre-deadline job every three hours.
        for chain in (tasks.FORECAST_COMMAND, tasks.DEADLINE_COMMAND):
            for step in chain.split("&&"):
                _, _, name, *args = shlex.split(step)
                with self.subTest(step=step.strip()):
                    load_command_class("etl", name).create_parser("manage.py", name).parse_args(args)
        self.assertIn("run_forecast --sync &&", tasks.DEADLINE_COMMAND)

    def test_forecast_jobs_stop_at_the_first_failed_step(self):
        # With ";" the job carried on after a failure and exited with the last step's code.
        for chain in (tasks.FORECAST_COMMAND, tasks.DEADLINE_COMMAND):
            self.assertNotIn(";", chain)
            # Swap each manage.py call for a shell stand-in: run_forecast fails, the rest would pass.
            script = chain.replace("python manage.py run_forecast", "false", 1).replace("python manage.py", "echo ran")
            out = subprocess.run(["sh", "-c", script], capture_output=True, text=True, timeout=30)
            self.assertNotEqual(out.returncode, 0)
            self.assertEqual(out.stdout, "", "nothing runs, and nothing is stamped, after the failure")


class StartupMemoryTests(SimpleTestCase):
    def test_web_and_worker_processes_start_without_the_heavy_data_libraries(self):
        # pandas, scipy and scikit-learn cost each process ~100 MB; the web service and the
        # Celery worker share a 512 MB instance, so they load only where a request needs them.
        code = (
            "import sys, django; django.setup()\n"
            "from django.urls import get_resolver; get_resolver().url_patterns\n"
            "from fpl_platform.celery import app; app.loader.import_default_modules()\n"
            # Modules that requests and the worker's small tasks import on first use: the
            # homepage (also Render's health check), Model Lab, the player-analysis pages
            # and the 15-minute and 3-hourly tasks.
            "import etl.forecast.records, etl.forecast.views, etl.services.player_analysis\n"
            "import etl.services.forecast_sync, etl.services.price_changes, etl.services.planner\n"
            "print('LOADED=' + ','.join(m for m in ('pandas', 'numpy', 'scipy', 'sklearn', 'joblib') if m in sys.modules))\n"
        )
        env = {**os.environ, "DJANGO_SETTINGS_MODULE": "fpl_platform.settings"}
        out = subprocess.run([sys.executable, "-c", code], cwd=Path(__file__).resolve().parents[2], env=env,
                             capture_output=True, text=True, timeout=120)
        self.assertEqual(out.returncode, 0, out.stderr[-2000:])
        loaded = [line for line in out.stdout.splitlines() if line.startswith("LOADED=")]
        self.assertEqual(loaded, ["LOADED="])
