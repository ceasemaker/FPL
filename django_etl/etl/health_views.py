"""Read-only health endpoints for an uptime monitor."""
from django.http import JsonResponse
from django.views.decorators.http import require_GET

from etl.services.pipeline_health import health_payload


@require_GET
def data_health(request):
    """Is the data still refreshing? 200 when every expected step is fresh, 503 when one is stale.

    ``/api/landing/`` stays Render's health check: this one says the pipeline
    is behind, not that the website is down.
    """
    payload = health_payload()
    response = JsonResponse(payload, status=200 if payload["status"] == "ok" else 503)
    response["Cache-Control"] = "no-store"
    return response
