"""Stamp a pipeline step as having succeeded (see etl/services/pipeline_health.py).

    python manage.py run_forecast && python manage.py record_step run_forecast

Used by the forecast jobs, which are shell chains rather than ``run_job`` jobs.
"""
from django.core.management.base import BaseCommand

from etl.services.pipeline_health import record_success


class Command(BaseCommand):
    help = "Record that a pipeline step just succeeded"

    def add_arguments(self, parser):
        parser.add_argument("step")

    def handle(self, *args, **options):
        record_success([options["step"]])
        self.stdout.write(f"Recorded success of {options['step']}")
