"""Reading numbers out of a query string without trusting them.

Two rules, used by every API view:

- Sizing knobs (page, limit, days, horizon...) never fail a request: a missing
  or unreadable value becomes the default, and anything out of range is pulled
  back to the nearest allowed value.
- Values that choose WHICH data comes back (season, gameweek, a manager id) are
  strict: a bad one is a 400 with a plain message, because quietly answering
  for a different season or gameweek would mislead.
"""
from __future__ import annotations

import math

from django.http import JsonResponse


def int_param(request, name: str, default, lo: int, hi: int):
    """Whole-number knob in ``lo..hi``; the default when missing or unreadable."""
    raw = request.GET.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return max(lo, min(value, hi))


def float_param(request, name: str, default, lo: float, hi: float):
    """Decimal knob in ``lo..hi``; the default when missing, unreadable, NaN or infinite."""
    raw = request.GET.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = float(raw)
    except ValueError:
        return default
    if not math.isfinite(value):
        return default
    return max(lo, min(value, hi))


def strict_int_param(request, name: str, lo: int, hi: int, default=None, message: str | None = None):
    """``(value, None)``, or ``(None, 400 response)`` when the value is given but
    is not a whole number in ``lo..hi``. Missing gives ``(default, None)``."""
    raw = request.GET.get(name)
    if raw is None or raw.strip() == "":
        return default, None
    try:
        value = int(raw)
    except ValueError:
        value = None
    if value is None or not lo <= value <= hi:
        return None, JsonResponse({"error": message or f"{name} must be a whole number from {lo} to {hi}."}, status=400)
    return value, None
