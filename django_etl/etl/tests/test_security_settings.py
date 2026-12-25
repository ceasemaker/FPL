"""Production security settings.

Settings are decided once, when the module is imported, from the environment.
So each case starts a fresh Python process with the environment it needs and
reads back what the settings (and a real response) look like.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

from django.test import SimpleTestCase

DJANGO_DIR = Path(__file__).resolve().parents[2]

# Everything settings.py reads to choose its security and database behaviour.
_CLEARED = (
    "SECRET_KEY",
    "DJANGO_SECRET_KEY",
    "DEBUG",
    "DJANGO_DEBUG",
    "ALLOWED_HOSTS",
    "DJANGO_ALLOWED_HOSTS",
    "DATABASE_URL",
    "POSTGRES_HOST",
    "USE_POSTGRES",
)

_READ_SETTINGS = """
import json
from django.conf import settings
print(json.dumps({
    "debug": settings.DEBUG,
    "secret_key": settings.SECRET_KEY,
    "allowed_hosts": settings.ALLOWED_HOSTS,
    "hsts_seconds": settings.SECURE_HSTS_SECONDS,
    "hsts_subdomains": settings.SECURE_HSTS_INCLUDE_SUBDOMAINS,
    "hsts_preload": settings.SECURE_HSTS_PRELOAD,
    "session_cookie_secure": settings.SESSION_COOKIE_SECURE,
    "csrf_cookie_secure": settings.CSRF_COOKIE_SECURE,
    "ssl_redirect": settings.SECURE_SSL_REDIRECT,
    "cors_credentials": settings.CORS_ALLOW_CREDENTIALS,
    "db_engine": settings.DATABASES["default"]["ENGINE"],
}))
"""

# Requests through the real middleware stack. The URL does not exist, so no
# database or cache is touched; SecurityMiddleware still handles the response.
_REQUESTS = """
import json
from django.test import Client
client = Client()
https = client.get("/api/does-not-exist/", HTTP_HOST="aerofpl.net", HTTP_X_FORWARDED_PROTO="https")
http = client.get("/api/does-not-exist/", HTTP_HOST="aerofpl.net")
print(json.dumps({
    "https_status": https.status_code,
    "https_hsts": https.headers.get("Strict-Transport-Security"),
    "http_status": http.status_code,
    "http_hsts": http.headers.get("Strict-Transport-Security"),
}))
"""


def _env(**overrides):
    env = {k: v for k, v in os.environ.items() if k not in _CLEARED}
    env["DJANGO_SETTINGS_MODULE"] = "fpl_platform.settings"
    env.update(overrides)
    return env


def _run(args, **env):
    return subprocess.run(
        [sys.executable, *args],
        cwd=DJANGO_DIR, env=_env(**env), capture_output=True, text=True, timeout=120,
    )


def _script(**env):
    """Load settings the way a standalone ETL or analysis script does."""
    return _run(["-c", _READ_SETTINGS], **env)


def _gunicorn(**env):
    """Load the real web app with gunicorn, without binding a port."""
    return _run(["-m", "gunicorn", "--check-config", "fpl_platform.wsgi:application"], **env)


def _celery(**env):
    """Load the real Celery app; `report` needs no broker connection."""
    return _run(["-m", "celery", "-A", "fpl_platform", "report"], **env)


def _manage_py(code, **env):
    return _run(["manage.py", "shell", "-c", code], **env)


def _json(result):
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


class SecretKeyTests(SimpleTestCase):
    def test_gunicorn_and_celery_refuse_to_start_without_a_secret_key_when_debug_is_off(self):
        for start in (_gunicorn, _celery):
            with self.subTest(start=start.__name__):
                result = start()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("SECRET_KEY is not set", result.stdout + result.stderr)

    def test_gunicorn_and_celery_start_with_a_secret_key(self):
        for start in (_gunicorn, _celery):
            with self.subTest(start=start.__name__):
                result = start(SECRET_KEY="k" * 50)
                self.assertEqual(result.returncode, 0, result.stderr[-2000:])

    def test_standalone_scripts_run_without_a_key_but_never_with_a_known_one(self):
        # The ETL and analysis scripts call django.setup() directly; they sign
        # nothing and must keep running on a machine with no key exported.
        first, second = _script(), _script()
        key_one, key_two = _json(first)["secret_key"], _json(second)["secret_key"]
        self.assertGreaterEqual(len(key_one), 50)
        self.assertNotEqual(key_one, key_two)
        self.assertIn("SECRET_KEY is not set", first.stderr)

    def test_django_secret_key_alias_is_accepted(self):
        got = _json(_script(DJANGO_SECRET_KEY="alias-key"))
        self.assertEqual(got["secret_key"], "alias-key")

    def test_build_commands_run_without_a_key_but_never_with_a_known_one(self):
        # build.sh runs migrate and collectstatic; they must not be able to
        # break a deploy, and must not use a key anyone could read in the repo.
        first = _manage_py(_READ_SETTINGS)
        second = _manage_py(_READ_SETTINGS)
        key_one, key_two = _json(first)["secret_key"], _json(second)["secret_key"]
        self.assertGreaterEqual(len(key_one), 50)
        self.assertNotEqual(key_one, key_two)
        self.assertIn("SECRET_KEY is not set", first.stderr)

    def test_local_development_with_debug_on_needs_no_environment(self):
        got = _json(_script(DEBUG="true"))
        self.assertTrue(got["debug"])
        self.assertTrue(got["secret_key"])
        self.assertEqual(got["allowed_hosts"], ["*"])
        self.assertEqual(got["hsts_seconds"], 0)
        self.assertFalse(got["session_cookie_secure"])
        self.assertFalse(got["csrf_cookie_secure"])


class ProductionSettingsTests(SimpleTestCase):
    def test_debug_off_turns_on_hsts_and_secure_cookies(self):
        got = _json(_script(SECRET_KEY="k" * 50))
        self.assertFalse(got["debug"])
        self.assertEqual(got["hsts_seconds"], 7 * 24 * 60 * 60)
        self.assertFalse(got["hsts_subdomains"])
        self.assertFalse(got["hsts_preload"])
        self.assertTrue(got["session_cookie_secure"])
        self.assertTrue(got["csrf_cookie_secure"])
        # Render forces HTTPS itself and health-checks over plain HTTP.
        self.assertFalse(got["ssl_redirect"])
        self.assertFalse(got["cors_credentials"])

    def test_allowed_hosts_never_falls_back_to_any_host_in_production(self):
        got = _json(_script(SECRET_KEY="k" * 50))
        self.assertNotIn("*", got["allowed_hosts"])
        self.assertIn("aerofpl.net", got["allowed_hosts"])
        self.assertIn(".onrender.com", got["allowed_hosts"])

    def test_allowed_hosts_from_the_environment_wins(self):
        got = _json(_script(SECRET_KEY="k" * 50, ALLOWED_HOSTS="a.example,b.example"))
        self.assertEqual(got["allowed_hosts"], ["a.example", "b.example"])

    def test_https_responses_carry_hsts_and_plain_http_is_not_redirected(self):
        got = _json(_manage_py(_REQUESTS, SECRET_KEY="k" * 50))
        # Behind Render's proxy HTTPS arrives as X-Forwarded-Proto: https.
        self.assertEqual(got["https_hsts"], "max-age=604800")
        self.assertEqual(got["https_status"], 404)
        # The health check comes in over plain HTTP: answered, not redirected.
        self.assertEqual(got["http_status"], 404)
        self.assertIsNone(got["http_hsts"])

    def test_debug_on_sends_no_hsts(self):
        got = _json(_manage_py(_REQUESTS, DEBUG="true"))
        self.assertIsNone(got["https_hsts"])


class ConnectionDetailsNotLoggedTests(SimpleTestCase):
    def test_starting_up_prints_nothing_about_the_database_url(self):
        result = _script(
            SECRET_KEY="k" * 50,
            DATABASE_URL="postgresql://dbuser:hunter2@db-host.internal:5432/fpl_db",
        )
        got = _json(result)
        self.assertEqual(got["db_engine"], "django.db.backends.postgresql")
        output = result.stdout + result.stderr
        for leaked in ("postgresql://", "dbuser", "hunter2", "db-host", "DATABASE_URL"):
            self.assertNotIn(leaked, output)
