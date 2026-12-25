from pathlib import Path
import os
import sys

def env_bool(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.lower() in {"1", "true", "yes", "on"}


BASE_DIR = Path(__file__).resolve().parent.parent

DEBUG = env_bool("DEBUG", default=env_bool("DJANGO_DEBUG", default=False))

def _is_server_process() -> bool:
    """True for the programs that serve traffic or run jobs (gunicorn, Celery).

    Everything else that loads these settings is a one-off: manage.py commands
    (the build's migrate and collectstatic, the tests, the dev runserver) and
    the standalone ETL and analysis scripts that call django.setup().
    """
    program = Path(sys.argv[0])
    name = program.parent.name if program.name == "__main__.py" else program.name  # python -m gunicorn
    return name in {"gunicorn", "celery", "uvicorn", "daphne", "hypercorn"}


SECRET_KEY = os.getenv("SECRET_KEY") or os.getenv("DJANGO_SECRET_KEY")
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "insecure-local-dev-key-debug-only"
    elif _is_server_process():
        from django.core.exceptions import ImproperlyConfigured

        raise ImproperlyConfigured(
            "SECRET_KEY is not set. Set the SECRET_KEY environment variable "
            "(or DJANGO_SECRET_KEY) before starting the server or Celery. "
            "For local development set DEBUG=true instead."
        )
    else:
        # One-off commands and scripts must keep working without a key (a
        # missing key must not break the build), but never on a key anyone can
        # read in the repo: they get a random one that dies with the process.
        import secrets

        SECRET_KEY = secrets.token_urlsafe(50)
        print(
            "WARNING: SECRET_KEY is not set; using a throwaway key for this process only.",
            file=sys.stderr,
        )

_allowed_hosts = os.getenv("ALLOWED_HOSTS") or os.getenv("DJANGO_ALLOWED_HOSTS")
if _allowed_hosts:
    ALLOWED_HOSTS = [host.strip() for host in _allowed_hosts.split(",") if host.strip()]
elif DEBUG:
    ALLOWED_HOSTS = ["*"]
else:
    # Never fall back to "any host" in production: use the known addresses.
    # A safety net only; render.yaml sets ALLOWED_HOSTS and is the real source.
    ALLOWED_HOSTS = [
        "aerofpl.net",
        "www.aerofpl.net",
        "api.aerofpl.net",
        ".onrender.com",
        "localhost",
        "127.0.0.1",
        "[::1]",
    ]

if not DEBUG:
    # Render's proxy (behind Cloudflare) terminates HTTPS and tells us so with
    # this header. Without it Django thinks every request is plain HTTP and
    # never sends the HSTS header.
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    # One week, this host only, no preload: easy to back out. Raise it once it
    # has been live without trouble.
    SECURE_HSTS_SECONDS = 7 * 24 * 60 * 60
    SECURE_HSTS_INCLUDE_SUBDOMAINS = False
    SECURE_HSTS_PRELOAD = False
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    # SECURE_SSL_REDIRECT stays off on purpose: Render already forces HTTPS, and
    # its health check calls /api/landing/ over plain HTTP inside the network,
    # so a redirect here would fail the health check.

# The homepage captain pick comes from the points model, which has not been
# validated against past gameweeks. Keep it off until it has.
CAPTAIN_PICK_ENABLED = env_bool("CAPTAIN_PICK_ENABLED", default=False)

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "etl",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "fpl_platform.middleware.ApiGZipMiddleware",  # compress /api/ JSON only
    "whitenoise.middleware.WhiteNoiseMiddleware",  # Add WhiteNoise for static files
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "fpl_platform.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "fpl_platform.wsgi.application"
ASGI_APPLICATION = "fpl_platform.asgi.application"

from typing import Any


def _postgres_database() -> dict[str, Any]:
    # Support Render's DATABASE_URL format. Nothing about the connection is
    # printed: process logs are not a safe place for hosts or credentials.
    database_url = os.getenv("DATABASE_URL")
    if database_url:
        # Parse DATABASE_URL (format: postgresql://user:password@host:port/dbname)
        try:
            from urllib.parse import urlparse
            result = urlparse(database_url)
            if result.scheme in ['postgresql', 'postgres']:
                return {
                    "ENGINE": "django.db.backends.postgresql",
                    "NAME": result.path[1:],  # Remove leading '/'
                    "USER": result.username,
                    "PASSWORD": result.password,
                    "HOST": result.hostname,
                    "PORT": result.port or 5432,
                }
        except Exception:
            # Fall through to individual env vars. The error text can quote the
            # URL, so it is not printed.
            print("ERROR: DATABASE_URL could not be parsed; using POSTGRES_* variables", file=sys.stderr)

    # Fallback to individual environment variables
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("POSTGRES_DB", "fpl_db"),
        "USER": os.getenv("POSTGRES_USER", "fpl_user"),
        "PASSWORD": os.getenv("POSTGRES_PASSWORD", "fpl_password"),
        "HOST": os.getenv("POSTGRES_HOST", "localhost"),
        "PORT": os.getenv("POSTGRES_PORT", "5432"),
    }


def _sqlite_database() -> dict[str, Any]:
    return {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }


if os.getenv("DATABASE_URL") or os.getenv("POSTGRES_HOST") or env_bool("USE_POSTGRES", default=False):
    DATABASES = {"default": _postgres_database()}
else:
    DATABASES = {"default": _sqlite_database()}

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = os.getenv("TZ", "UTC")
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# The React app is built into frontend/dist by build.sh and served by the same
# process: WhiteNoise serves its files (/, /assets/*, favicon) directly from
# WHITENOISE_ROOT, and fpl_platform.views.spa_index returns index.html for any
# non-API route so client-side routing works on a hard refresh.
# The public address search engines should list (canonical links, sitemap).
SITE_URL = os.getenv("SITE_URL", "https://aerofpl.net")
FRONTEND_DIST = Path(os.getenv("FRONTEND_DIST", BASE_DIR.parent / "frontend" / "dist"))
WHITENOISE_ROOT = FRONTEND_DIST if FRONTEND_DIST.is_dir() else None
WHITENOISE_INDEX_FILE = True
WHITENOISE_MIMETYPES = {".webmanifest": "application/manifest+json"}
# Local runserver: pick up fresh frontend builds without a restart.
WHITENOISE_AUTOREFRESH = os.getenv("WHITENOISE_AUTOREFRESH", "").lower() == "true"


def _vite_asset_is_immutable(path, url):
    """Vite content-hashes everything under /assets/, so cache those forever."""
    return url.startswith("/assets/")


WHITENOISE_IMMUTABLE_FILE_TEST = _vite_asset_is_immutable
STATICFILES_STORAGE = "whitenoise.storage.CompressedManifestStaticFilesStorage"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Redis Configuration
# Support both REDIS_URL (Render format) and individual components (local dev)
REDIS_URL = os.getenv("REDIS_URL")
if not REDIS_URL:
    REDIS_HOST = os.getenv("REDIS_HOST", "localhost")
    REDIS_PORT = os.getenv("REDIS_PORT", "6379")
    REDIS_PASSWORD = os.getenv("REDIS_PASSWORD", "")
    REDIS_DB = os.getenv("REDIS_DB", "0")
    
    # Build Redis URL with optional password
    if REDIS_PASSWORD:
        REDIS_URL = f"redis://:{REDIS_PASSWORD}@{REDIS_HOST}:{REDIS_PORT}/{REDIS_DB}"
    else:
        REDIS_URL = f"redis://{REDIS_HOST}:{REDIS_PORT}/{REDIS_DB}"

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": REDIS_URL,
        "KEY_PREFIX": "fpl",
        "TIMEOUT": 1800,  # 30 minutes default
    }
}
# Tests get their own in-memory cache: they clear and seed it, which must never
# touch the Redis a running server reads from.
if "test" in sys.argv[1:2]:
    CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

LOG_LEVEL = os.getenv("DJANGO_LOG_LEVEL", "INFO")

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        }
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "verbose",
        }
    },
    "root": {
        "handlers": ["console"],
        "level": LOG_LEVEL,
    },
}

# Error monitoring: off unless SENTRY_DSN is set (see ENV_VARIABLES.md).
from fpl_platform.monitoring import init_sentry  # noqa: E402

init_sentry(os.getenv("SENTRY_DSN"))

# Celery Configuration
CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = REDIS_URL
CELERY_ACCEPT_CONTENT = ['json']
CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_TIMEZONE = 'Europe/London'
CELERY_ENABLE_UTC = True
CELERY_TASK_TRACK_STARTED = True
CELERY_TASK_TIME_LIMIT = 3600  # 1 hour max per task
CELERY_WORKER_MAX_TASKS_PER_CHILD = 50

# CORS Configuration
CORS_ALLOWED_ORIGINS = os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:3000").split(",")
# The site and its API share one origin and nothing sends cookies across
# origins, so other sites are not allowed to make credentialed requests.
CORS_ALLOW_CREDENTIALS = False
CSRF_TRUSTED_ORIGINS = CORS_ALLOWED_ORIGINS
