"""Error monitoring (Sentry). Does nothing unless SENTRY_DSN is set."""
import os


def init_sentry(dsn):
    """Start Sentry for the web service, the Celery worker and jobs. Returns whether it started."""
    if not dsn:
        return False
    # Imported here so a service without a DSN never loads the SDK.
    import sentry_sdk
    from sentry_sdk.integrations.celery import CeleryIntegration
    from sentry_sdk.integrations.django import DjangoIntegration

    sentry_sdk.init(
        dsn=dsn,
        integrations=[DjangoIntegration(), CeleryIntegration()],
        environment=os.getenv("SENTRY_ENVIRONMENT", "production"),
        release=os.getenv("RENDER_GIT_COMMIT") or None,
        traces_sample_rate=0.0,  # errors only: no performance tracing
        send_default_pii=False,  # no IP addresses, cookies or request bodies
    )
    return True
