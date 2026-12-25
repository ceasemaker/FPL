"""Bad query values, bounded cache keys and FPL error mapping on the public API."""
from __future__ import annotations

from datetime import timedelta
from unittest import mock

import requests
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from ..models import Athlete, GameweekSummary, PriceSnapshot, SofasportFixture, SofasportLineup, Team, Top100Summary
from ..services import planner


def cache_keys() -> set[str]:
    """Every key in the test cache (local memory), to count what a request stored."""
    return set(cache._cache)


class BadQueryValueTests(TestCase):
    """Each of these was an HTTP 500 on production."""

    def setUp(self):
        cache.clear()
        ars = Team.objects.create(id=1, code=3, name="Arsenal", short_name="ARS")
        Athlete.objects.create(id=1, code=100, web_name="Raya", team=ars, element_type=1, now_cost=55, total_points=80)
        Top100Summary.objects.create(game_week=5, template_squad=[{"athlete_id": 1, "percentage": 12, "count": 12}])

    def test_unreadable_knobs_fall_back_to_the_default(self):
        page = self.client.get("/api/players/?page=abc&page_size=lots")
        self.assertEqual((page.status_code, page.json()["page"], page.json()["page_size"]), (200, 1, 50))
        diff = self.client.get("/api/top100/differentials/?max_ownership=x")
        self.assertEqual((diff.status_code, diff.json()["max_ownership"]), (200, 15.0))
        self.assertEqual(self.client.get("/api/sofasport/player/1/recent-matches/?limit=x").status_code, 200)
        days = self.client.get("/api/fixtures/upcoming/?days=x")
        self.assertEqual((days.status_code, days.json()["days_ahead"]), (200, 7))

    def test_out_of_range_knobs_are_pulled_back_into_range(self):
        days = self.client.get("/api/fixtures/upcoming/?days=99999999999")
        self.assertEqual((days.status_code, days.json()["days_ahead"]), (200, 60))
        page = self.client.get("/api/players/?page=-4&page_size=99999999999").json()
        self.assertEqual((page["page"], page["page_size"]), (1, 1000))
        for value in ("nan", "inf", "-inf", "1e999"):
            diff = self.client.get(f"/api/top100/differentials/?max_ownership={value}")
            self.assertEqual(diff.status_code, 200, value)
            self.assertTrue(0 <= diff.json()["max_ownership"] <= 100, value)
        self.assertEqual(self.client.get("/api/matches/calendar/?days=99999999999").status_code, 200)

    def test_values_that_choose_the_data_are_refused_not_guessed(self):
        for url in (
            "/api/top100/template/?gameweek=abc",
            "/api/top100/transfers/?gameweek=99",
            "/api/top100/differentials/?gameweek=abc",
            "/api/top100/chart/?entry_id=abc",
            "/api/top100/chart/?start_gw=x",
            "/api/top100/chart/?end_gw=99",
            "/api/teams/3/?season=1899",
            "/api/teams/3/?season=abc",
            "/api/top100/chart/?entry_id=99999999999999999999",
            "/api/stats-explorer/?season=abc",
            "/api/stats-explorer/?season=99999999999",
            "/api/matches/calendar/?start=0001-01-01",
        ):
            response = self.client.get(url)
            self.assertEqual(response.status_code, 400, url)
            self.assertIn("error", response.json(), url)


class BoundedCacheKeyTests(TestCase):
    def setUp(self):
        cache.clear()
        self.ars = Team.objects.create(id=1, code=3, name="Arsenal", short_name="ARS")
        for i, (name, points) in enumerate([("Raya", 80), ("Saka", 120), ("Rice", 90)], start=1):
            Athlete.objects.create(id=i, code=100 + i, web_name=name, second_name=name, team=self.ars, element_type=3, now_cost=60, total_points=points)

    def test_player_searches_are_never_cached(self):
        for term in ("ra", "sa", "ri", "zzz", "x" * 500):
            self.assertEqual(self.client.get(f"/api/players/?search={term}&page_size=10").status_code, 200)
        self.assertEqual([k for k in cache_keys() if "players_list" in k], [])
        # ...so a new signing shows up in the very next search.
        self.assertEqual(self.client.get("/api/players/?search=rayan").json()["total"], 0)
        Athlete.objects.create(id=9, code=109, web_name="Rayan", second_name="Rayan", team=self.ars, element_type=3, now_cost=45)
        self.assertEqual(self.client.get("/api/players/?search=rayan").json()["total"], 1)

    def test_the_full_list_the_players_page_loads_is_still_cached(self):
        self.assertEqual(self.client.get("/api/players/?page_size=1000").json()["total"], 3)
        Athlete.objects.create(id=9, code=109, web_name="Rayan", team=self.ars, element_type=3, now_cost=45)
        self.assertEqual(self.client.get("/api/players/?page_size=1000").json()["total"], 3)  # from the cache
        self.assertEqual(len([k for k in cache_keys() if "players_list" in k]), 1)

    def test_odd_page_sizes_empty_pages_and_unknown_clubs_store_nothing(self):
        for query in ("page_size=37", "page_size=11&page=2", "page=500", "team=nowhere", "team=xx1&page_size=1000"):
            self.assertEqual(self.client.get(f"/api/players/?{query}").status_code, 200, query)
        self.assertEqual([k for k in cache_keys() if "players_list" in k], [])
        # A club is matched whatever its case, under one key.
        self.assertEqual(self.client.get("/api/players/?team=ars").json()["total"], 3)
        self.assertEqual(self.client.get("/api/players/?team=ARS").json()["total"], 3)
        self.assertEqual(len([k for k in cache_keys() if "players_list" in k]), 1)

    def test_upcoming_fixtures_key_ignores_junk_and_order(self):
        soon = timezone.now() + timedelta(days=2)
        SofasportFixture.objects.create(sofasport_event_id=1, competition="PL", kickoff_time=soon, sofasport_home_team_id=1, sofasport_away_team_id=2)
        SofasportFixture.objects.create(sofasport_event_id=2, competition="UCL", kickoff_time=soon, sofasport_home_team_id=1, sofasport_away_team_id=2)
        SofasportFixture.objects.create(sofasport_event_id=3, competition="FAC", kickoff_time=soon, sofasport_home_team_id=1, sofasport_away_team_id=2)
        for query in ("competitions=PL,UCL", "competitions=ucl,pl&junk=1", "competitions=UCL,PL,PL,NOPE&x=2&y=3"):
            body = self.client.get(f"/api/fixtures/upcoming/?{query}").json()
            self.assertEqual(sorted(f["competition"] for f in body["fixtures"]), ["PL", "UCL"], query)
        self.assertEqual(len([k for k in cache_keys() if "upcoming_fixtures_odds" in k]), 1)
        self.assertEqual(self.client.get("/api/fixtures/upcoming/?anything=1").json()["total_count"], 3)

    def test_differentials_keep_one_entry_per_gameweek_and_still_filter(self):
        Top100Summary.objects.create(game_week=5, template_squad=[
            {"athlete_id": 1, "percentage": 5, "count": 5}, {"athlete_id": 2, "percentage": 12, "count": 12},
            {"athlete_id": 3, "percentage": 40, "count": 40}, {"athlete_id": 77, "percentage": 3, "count": 3}])
        names = lambda q: [d["web_name"] for d in self.client.get(f"/api/top100/differentials/?{q}").json()["differentials"]]
        self.assertEqual(names("max_ownership=10"), ["Raya"])
        self.assertEqual(names("max_ownership=15"), ["Saka", "Raya"])  # most points first
        self.assertEqual(names("max_ownership=12.0001"), ["Saka", "Raya"])
        self.assertEqual(names("max_ownership=100&gameweek=5"), ["Saka", "Rice", "Raya"])
        self.assertEqual(names("max_ownership=4.9"), [])
        self.assertEqual(len([k for k in cache_keys() if "top100_differentials" in k]), 2)  # "latest" and gameweek 5

    def test_recent_matches_limit_applies_after_the_cache(self):
        raya = Athlete.objects.get(id=1)
        for n in range(1, 4):
            fixture = SofasportFixture.objects.create(sofasport_event_id=n, competition="PL", kickoff_time=timezone.now() - timedelta(days=n),
                                                      sofasport_home_team_id=1, sofasport_away_team_id=2)
            SofasportLineup.objects.create(sofasport_player_id=50, athlete=raya, fixture=fixture, team=self.ars, sofasport_team_id=1, player_name="Raya")
        url = "/api/sofasport/player/1/recent-matches/"
        first = self.client.get(url + "?limit=1").json()
        self.assertEqual((len(first["matches"]), first["total_count"], first["matches"][0]["event_id"]), (1, 1, "1"))
        self.assertEqual(len(self.client.get(url + "?limit=3").json()["matches"]), 3)  # was 1: the first limit stuck
        self.assertEqual(len(self.client.get(url + "?limit=99999").json()["matches"]), 3)
        self.assertEqual(len([k for k in cache_keys() if "player_recent_matches" in k]), 1)

    def test_hand_picked_price_histories_and_radar_comparisons_store_nothing(self):
        self.assertEqual(self.client.get("/api/sofasport/compare/radar/?player_ids=1,2").status_code, 200)
        self.assertEqual(self.client.get("/api/sofasport/compare/radar/?player_ids=" + ",".join(map(str, range(1, 40)))).status_code, 400)
        for athlete_id in (1, 2):
            PriceSnapshot.objects.create(athlete_id=athlete_id, snapshot_time=timezone.now(), cost=60, transfers_in_total=10, transfers_out_total=5)
        picked = self.client.get("/api/price-predictor/history/?player_ids=1,2&directions=in,out")
        self.assertEqual(picked.status_code, 200)
        self.assertEqual(self.client.get("/api/price-predictor/history/?player_ids=" + ",".join(map(str, range(1, 52)))).status_code, 400)
        self.assertEqual(cache_keys(), set())


def http_error(status: int) -> requests.HTTPError:
    response = requests.Response()
    response.status_code = status
    return requests.HTTPError(f"{status} from FPL", response=response)


class FlakyFPL:
    """An FPL that answers until the named call, which fails the way ``requests`` fails."""

    def __init__(self, failing: str | None = None, error: Exception | None = None):
        self.failing, self.error = failing, error

    def _answer(self, name, value):
        if name == self.failing:
            raise self.error
        return value

    def get_manager_info(self, manager_id):
        return self._answer("info", {"player_first_name": "Ann", "player_last_name": "Manager", "name": "Ann's XI", "leagues": {"classic": []}})

    def get_manager_picks(self, manager_id, event):
        return self._answer("picks", {"active_chip": None, "entry_history": {"bank": 15}, "picks": [{"element": 1, "position": 1}]})

    def get_manager_history(self, manager_id):
        return self._answer("history", {"current": [], "chips": []})

    def get_manager_transfers(self, manager_id):
        return self._answer("transfers", [])

    def get_league_standings(self, league_id, page=1):
        return self._answer("standings", {"league": {"name": "Office"}, "standings": {"results": []}})


class FPLErrorMappingTests(TestCase):
    """Only FPL's own 404 means "no such manager"; anything else is FPL being unavailable."""

    BUSY = "FPL is busy right now, try again shortly."

    def setUp(self):
        cache.clear()
        now = timezone.now()
        GameweekSummary.objects.create(season=2026, gameweek=2, deadline_time=now - timedelta(days=3))
        GameweekSummary.objects.create(season=2026, gameweek=3, deadline_time=now + timedelta(days=3))
        ars = Team.objects.create(id=1, code=3, name="Arsenal", short_name="ARS")
        Athlete.objects.create(id=1, code=100, web_name="Raya", team=ars, element_type=1, now_cost=55)

    def get(self, url, fpl):
        with mock.patch("etl.services.planner.FPLClient", return_value=fpl):
            return self.client.get(url)

    def test_fpl_404_is_manager_not_found(self):
        for call in ("info", "picks"):
            with self.assertRaises(planner.ManagerNotFound):
                planner.manager_squad(1, FlakyFPL(call, http_error(404)))
        response = self.get("/api/planner/1/", FlakyFPL("info", http_error(404)))
        self.assertEqual((response.status_code, response.json()["error"]), (404, "We couldn't find that FPL manager ID."))

    def test_timeouts_and_fpl_errors_are_not_reported_as_a_wrong_id(self):
        failures = [requests.Timeout("timed out"), requests.ConnectionError("reset"), http_error(503), http_error(500), ValueError("not JSON")]
        for error in failures:
            for call in ("info", "picks", "history", "transfers"):  # history and transfers used to be unhandled 500s
                cache.clear()
                with self.assertRaises(planner.FPLUnavailable, msg=f"{call}: {error!r}"):
                    planner.manager_squad(1, FlakyFPL(call, error))

    def test_pages_get_a_retryable_503_with_a_plain_message(self):
        for url in ("/api/planner/1/", "/api/planner/1/leagues/", "/api/rate-my-team/1/", "/api/planner/league/7/?manager=1"):
            for call, error in (("info", requests.Timeout("timed out")), ("history", http_error(503))):
                if "leagues" in url and call == "history":
                    continue  # the league list only reads the manager's info
                cache.clear()
                fpl = FlakyFPL(call, error)
                response = self.get(url, fpl)
                self.assertEqual((response.status_code, response.json()["error"]), (503, self.BUSY), f"{url} {call}")
                self.assertEqual(response["Retry-After"], "30")

    def test_a_league_fpl_cannot_serve_is_busy_but_a_missing_league_is_not(self):
        url = "/api/planner/league/7/?manager=1"
        for error in (requests.Timeout("timed out"), http_error(503)):
            cache.clear()
            response = self.get(url, FlakyFPL("standings", error))
            self.assertEqual((response.status_code, response.json()["error"], response["Retry-After"]), (503, self.BUSY, "30"))
        for status in (404, 403):  # no such league, or one FPL won't show us: retrying will not help
            cache.clear()
            missing = self.get(url, FlakyFPL("standings", http_error(status)))
            self.assertEqual((missing.status_code, missing.json()["error"]), (502, "That league couldn't be loaded from FPL. Try again in a minute."))

    def test_only_managers_fpl_knows_get_a_short_lived_chart_entry(self):
        Top100Summary.objects.create(game_week=1, template_team=[])
        Top100Summary.objects.create(game_week=2, template_team=[])
        known = {"current": [{"event": 1, "points": 60, "overall_rank": 5}, {"event": 2, "points": 71, "overall_rank": 4}]}
        with mock.patch("etl.services.top100_etl.FPLClient") as fpl, mock.patch("etl.services.fpl_client.FPLClient.get_manager_info", side_effect=requests.Timeout("slow")):
            history = fpl.return_value.__enter__.return_value.get_manager_history
            history.side_effect = lambda entry_id: known if entry_id == 5 else {"current": []}
            for entry_id in (5, 6, 7, 8):  # only 5 exists
                self.assertEqual(self.client.get(f"/api/top100/chart/?entry_id={entry_id}").status_code, 200)
            points = lambda q: [w["user_points"] for w in self.client.get(f"/api/top100/chart/?entry_id=5{q}").json()["chart_data"]]
            self.assertEqual((points(""), points("&start_gw=2"), points("&end_gw=1")), ([60, 71], [71], [60]))
            self.assertEqual([c.args[0] for c in history.call_args_list].count(5), 1)  # the repeats came from the cache
        keys = [k for k in cache._cache if "top100_chart" in k]
        self.assertEqual(len([k for k in keys if "user" in k]), 1)  # manager 5 only; unknown ids store nothing
        self.assertEqual(len(keys), 4)  # plus the shared top-100 series for the three windows asked for

    def test_a_healthy_fpl_still_loads_the_planner(self):
        response = self.get("/api/planner/1/", FlakyFPL())
        self.assertEqual((response.status_code, response.json()["teamName"]), (200, "Ann's XI"))
