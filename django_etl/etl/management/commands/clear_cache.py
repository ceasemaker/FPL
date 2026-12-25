"""Management command to clear the API cache after ETL updates."""
from django.core.cache import caches
from django.core.cache.backends.redis import RedisCache
from django.core.management.base import BaseCommand

# Cache entries that are not cached API data and must outlive a clear:
# the crash-loop counters written by etl.tasks.claim_attempt.
PROTECTED_PREFIXES = ("task-attempts:",)


def clear_cache_entries(cache):
    """Remove cached API data only. Returns how many Redis keys went (None off Redis).

    Django's ``cache.clear()`` on Redis is FLUSHDB: it empties the whole
    database whatever the KEY_PREFIX. The cache shares that database with the
    Celery queue, the task results and the crash-loop counters, so the nightly
    clear used to drop queued tasks and reset the counters. This walks the
    cache's own keys with SCAN (which does not block Redis the way KEYS does)
    and deletes just those.
    """
    if not isinstance(cache, RedisCache):
        cache.clear()  # local-memory cache (tests, no Redis): nothing else lives in it
        return None
    client = cache._cache.get_client(None, write=True)
    protected = tuple(cache.make_key(prefix) for prefix in PROTECTED_PREFIXES)
    deleted, batch = 0, []
    for key in client.scan_iter(match=cache.make_key("*"), count=500):
        name = key.decode() if isinstance(key, bytes) else key
        if name.startswith(protected):
            continue
        batch.append(key)
        if len(batch) >= 500:
            deleted += client.delete(*batch)
            batch = []
    if batch:
        deleted += client.delete(*batch)
    return deleted


class Command(BaseCommand):
    help = "Clear cached API data to force fresh data after an ETL run"

    def handle(self, *args, **options):
        self.stdout.write("Clearing cached API data...")
        deleted = clear_cache_entries(caches["default"])
        detail = "" if deleted is None else f" ({deleted} keys)"
        self.stdout.write(self.style.SUCCESS(f"✓ Cache cleared successfully{detail}"))
        self.stdout.write("Next API requests will rebuild cache with fresh data")
