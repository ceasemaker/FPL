"""Team news rides on the 15-minute price-tracker pass (services/availability.py)."""
from __future__ import annotations

import copy
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase

from ..models import Athlete, AthleteStat, Team
from ..services.availability import availability_version
from ..services.etl_runner import _sync_athletes
from ..services.price_changes import refresh_price_changes

TRACKER = {"price_change_percent": "10.0", "price_change_hourly_rate": 5, "price_change_locked_until": None,
           "price_change_calibrating": False, "price_change_projections": []}
FIT = {"status": "a", "news": "", "news_added": None, "chance_of_playing_this_round": None,
       "chance_of_playing_next_round": None, "now_cost": 80, "selected_by_percent": "20.0"}
BOOTSTRAP = {
    "game_config": {"settings": {"price_change_deadlines": []}, "status": {"price_change_last_updated": None}},
    "elements": [
        {"id": 1, "code": 101, "team": 1, "team_code": 3, "element_type": 3, "web_name": "Saka", **TRACKER, **FIT},
        {"id": 2, "code": 102, "team": 1, "team_code": 3, "element_type": 3, "web_name": "Rice", **TRACKER, **FIT},
    ],
}
INJURY = {"status": "d", "news": "Hamstring injury - 25% chance of playing", "news_added": "2026-12-25T11:30:00Z",
          "chance_of_playing_this_round": 25, "chance_of_playing_next_round": 25}


def client_for(bootstrap):
    class Client:
        def get_bootstrap_static(self):
            return bootstrap
    return Client()


def with_element(element_id, **changes):
    bootstrap = copy.deepcopy(BOOTSTRAP)
    for element in bootstrap["elements"]:
        if element["id"] == element_id:
            element.update(changes)
    return bootstrap


class AvailabilityRefreshTests(TestCase):
    def setUp(self):
        cache.clear()  # the test settings use an in-memory cache, never Redis
        team = Team.objects.create(id=1, code=3, name="Arsenal", short_name="ARS")
        for element in BOOTSTRAP["elements"]:
            Athlete.objects.create(id=element["id"], code=element["code"], first_name="A", second_name=element["web_name"],
                                   web_name=element["web_name"], element_type=3, team=team, team_code=3,
                                   status="a", news="", now_cost=80, selected_by_percent=Decimal("20.0"))
        refresh_price_changes(client_for(BOOTSTRAP))  # both rows now match the feed

    def test_new_team_news_reaches_the_athlete_row(self):
        result = refresh_price_changes(client_for(with_element(1, **INJURY)))

        self.assertEqual(result["availabilityUpdated"], 1)
        saka = Athlete.objects.get(id=1)
        self.assertEqual((saka.status, saka.news, saka.chance_of_playing_this_round, saka.chance_of_playing_next_round),
                         ("d", "Hamstring injury - 25% chance of playing", 25, 25))
        self.assertEqual(saka.news_added.isoformat(), "2026-12-25T11:30:00+00:00")
        rice = Athlete.objects.get(id=2)
        self.assertEqual((rice.status, rice.news, rice.chance_of_playing_next_round), ("a", "", None))

    def test_price_and_ownership_follow_the_feed(self):
        refresh_price_changes(client_for(with_element(2, now_cost=81, cost_change_event=1, cost_change_start=-2,
                                                      cost_change_event_fall=-1, cost_change_start_fall=2,
                                                      selected_by_percent="20.1")))

        rice = Athlete.objects.get(id=2)
        self.assertEqual((rice.now_cost, rice.cost_change_event, rice.cost_change_start, rice.cost_change_event_fall,
                          rice.cost_change_start_fall, rice.selected_by_percent), (81, 1, -2, -1, 2, Decimal("20.10")))

    def test_small_ownership_drift_alone_does_not_write_the_row(self):
        # Ownership moves a little for hundreds of players every pass; rewriting them
        # all every 15 minutes would churn the small database.
        self.assertEqual(refresh_price_changes(client_for(with_element(2, selected_by_percent="20.4")))["availabilityUpdated"], 0)
        self.assertEqual(Athlete.objects.get(id=2).selected_by_percent, Decimal("20.00"))

        self.assertEqual(refresh_price_changes(client_for(with_element(2, selected_by_percent="20.5")))["availabilityUpdated"], 1)
        self.assertEqual(Athlete.objects.get(id=2).selected_by_percent, Decimal("20.50"))

    def test_a_lost_version_key_starts_a_new_version(self):
        first = availability_version()
        cache.delete("availability:version")  # what Redis does when it evicts the key

        self.assertNotIn(availability_version(), (0, None))
        self.assertEqual(availability_version(), availability_version(), "stable between changes")
        self.assertGreaterEqual(availability_version(), first)

    def test_best_value_list_drops_a_player_ruled_out_after_the_pass(self):
        AthleteStat.objects.create(athlete_id=1, game_week=5, minutes=90, total_points=8)

        def ids():
            return [p["athlete_id"] for p in self.client.get("/api/top100/best-value/").json()["midfielders"]]

        self.assertIn(1, ids())  # now cached

        refresh_price_changes(client_for(with_element(1, status="i", news="Knee injury - Expected back 01 Feb")))

        self.assertNotIn(1, ids())

    def test_unchanged_rows_are_not_written(self):
        with patch.object(Athlete.objects, "bulk_update", wraps=Athlete.objects.bulk_update) as write:
            result = refresh_price_changes(client_for(BOOTSTRAP))
            self.assertEqual((result["updated"], result["availabilityUpdated"], write.call_count), (0, 0, 0))

            refresh_price_changes(client_for(with_element(1, **INJURY)))
            self.assertEqual([[a.id for a in call.args[0]] for call in write.call_args_list], [[1]],
                             "only the player whose news changed is written")

    def test_a_field_missing_from_the_feed_never_blanks_the_stored_flag(self):
        refresh_price_changes(client_for(with_element(1, **INJURY)))
        Athlete.objects.filter(id=1).update(cost_change_start_fall=3)
        bare = {**BOOTSTRAP, "elements": [{"id": 1, **TRACKER, "now_cost": None, "cost_change_start_fall": None,
                                           "news_added": "not a date", "chance_of_playing_next_round": "soon"}]}

        self.assertEqual(refresh_price_changes(client_for(bare))["availabilityUpdated"], 0)
        saka = Athlete.objects.get(id=1)
        self.assertEqual((saka.status, saka.news, saka.chance_of_playing_next_round, saka.now_cost, saka.cost_change_start_fall),
                         ("d", INJURY["news"], 25, 80, 3))
        self.assertEqual(saka.news_added.isoformat(), "2026-12-25T11:30:00+00:00")

    def test_the_pass_stores_what_the_daily_run_would_store(self):
        # Same converters as etl_runner._sync_athletes: after the daily run, a pass
        # over the same download must find nothing to change.
        elements = [{**e, **INJURY, "first_name": "A", "second_name": e["web_name"]} for e in BOOTSTRAP["elements"]]
        _sync_athletes(elements)

        self.assertEqual(refresh_price_changes(client_for({**BOOTSTRAP, "elements": elements}))["availabilityUpdated"], 0)

    def test_the_daily_run_also_rebuilds_cached_pages(self):
        # After the daily run the rows already match the feed, so the 15-minute
        # pass would never notice; the daily run has to move the version itself.
        before = availability_version()
        elements = [{**e, **INJURY, "first_name": "A", "second_name": e["web_name"]} for e in BOOTSTRAP["elements"]]

        with self.captureOnCommitCallbacks(execute=True):
            _sync_athletes(elements)

        self.assertNotEqual(availability_version(), before)

    def test_players_list_shows_the_news_after_the_pass(self):
        def row():
            return next(p for p in self.client.get("/api/players/").json()["players"] if p["id"] == 1)

        self.assertEqual((row()["status"], row()["news"], row()["chance"]), ("a", "", None))  # now cached

        refresh_price_changes(client_for(with_element(1, **INJURY)))

        self.assertEqual((row()["status"], row()["news"], row()["chance"], row()["news_added"]),
                         ("d", "Hamstring injury - 25% chance of playing", 25, "2026-12-25T11:30:00+00:00"))

    def test_home_news_feed_shows_the_news_after_the_pass(self):
        self.assertEqual(self.client.get("/api/landing/").json()["news"], [])  # now cached for a minute

        refresh_price_changes(client_for(with_element(1, **INJURY)))

        self.assertEqual([(n["id"], n["news"]) for n in self.client.get("/api/landing/").json()["news"]],
                         [(1, "Hamstring injury - 25% chance of playing")])

    def test_ownership_drift_alone_does_not_rebuild_cached_pages(self):
        before = availability_version()

        result = refresh_price_changes(client_for(with_element(2, selected_by_percent="20.9")))

        self.assertEqual((result["availabilityUpdated"], availability_version()), (1, before))
        refresh_price_changes(client_for(with_element(2, selected_by_percent="20.9", now_cost=81)))
        self.assertNotEqual(availability_version(), before, "a price change does")
