"""Team sheets before kick-off and the XI, substitutions and cards during a game (/api/matches/<id>/).

The feed shapes are recorded from the Premier League feed: the empty answer is what
it gave a day before a match; the filled ones are a finished match's, cut down. What
the feed gives in the hour before kick-off has not been seen yet.
"""
from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from ..models import PlMatch, TeamSeasonStat

CLIENT = "etl.services.pl_stats_client.PLStatsClient"
EMPTY = {"home_team": {"players": [], "teamId": "7", "formation": {}, "managers": []},
         "away_team": {"players": [], "teamId": "2", "formation": {}, "managers": []}}
ROWS = [["1"], ["2", "3", "4", "5"], ["6", "7"], ["8", "9", "10"], ["11"]]
SPOTS = ["Goalkeeper"] + ["Defender"] * 4 + ["Defensive Midfielder"] * 2 + ["Attacking Midfielder"] * 3 + ["Striker"]


def squad(team: str, offset: int = 0, formation: bool = True) -> dict:
    """Eleven starters and two substitutes; ids 1..13 (plus ``offset``)."""
    pid = lambda n: str(n + offset)
    players = [{"firstName": "First", "lastName": f"Starter{n}", "shirtNum": str(n), "isCaptain": n == 4, "id": pid(n), "position": SPOTS[n - 1]}
               for n in range(1, 12)]
    players += [{"firstName": "Geovany", "lastName": "Tcherno Quenda", "knownName": "Geovany Quenda", "subPosition": "Midfielder",
                 "shirtNum": "12", "isCaptain": False, "id": pid(12), "position": "Substitute"},
                {"firstName": "First", "lastName": "Sub13", "subPosition": "Defender", "shirtNum": "13", "isCaptain": False,
                 "id": pid(13), "position": "Substitute"}]
    shape = {"teamId": team, "formation": "4-2-3-1", "subs": [pid(12), pid(13)], "lineup": [[pid(int(x)) for x in row] for row in ROWS]}
    return {"players": players, "teamId": team, "formation": shape if formation else {}, "managers": []}


def filled(formation: bool = True) -> dict:
    return {"home_team": squad("7", 0, formation), "away_team": squad("2", 100, formation)}


class PreMatchLineupTests(TestCase):
    def setUp(self):
        cache.clear()
        for tid, name in (("7", "Aston Villa"), ("2", "Leeds United")):
            TeamSeasonStat.objects.create(competition_id=8, season=2026, opta_team_id=tid, name=name, stats={})

    def _match(self, minutes_to_kickoff: float, match_id: str = "60") -> None:
        PlMatch.objects.create(season=2026, match_id=match_id, home_team_id="7", away_team_id="2",
                               kickoff=timezone.now() + timedelta(minutes=minutes_to_kickoff))

    def _get(self, match_id: str = "60") -> dict:
        return self.client.get(f"/api/matches/{match_id}/").json()

    def test_team_sheets_show_from_ninety_minutes_before_kick_off(self):
        self._match(60)
        with patch(f"{CLIENT}.get_match_lineups", return_value=filled()) as feed, patch(f"{CLIENT}.get_match") as score:
            d = self._get()
            again = self._get()
        self.assertEqual((d["status"], d["score"], d["lineupsConfirmed"]), ("upcoming", None, True))
        self.assertEqual(d["formations"], {"7": "4-2-3-1", "2": "4-2-3-1"})
        home = [p for p in d["lineups"] if p["team_id"] == "7"]
        self.assertEqual(([p["player_id"] for p in home if p["starter"]], [p["name"] for p in home if not p["starter"]]),
                         ([str(n) for n in range(1, 12)], ["Geovany Quenda", "First Sub13"]))
        self.assertEqual([(p["formation_row"], p["formation_col"], p["position"], p["captain"]) for p in home if p["player_id"] in ("1", "4", "11")],
                         [(0, 0, "Goalkeeper", False), (1, 2, "Defender", True), (4, 0, "Striker", False)])
        self.assertEqual(len([p for p in d["lineups"] if p["team_id"] == "2" and p["starter"]]), 11)
        self.assertEqual(again["lineups"], d["lineups"])
        feed.assert_called_once()  # one request, then the cache
        score.assert_not_called()  # the score feed is not asked before kick-off

    def test_empty_feed_shows_nothing_new(self):
        self._match(60)
        with patch(f"{CLIENT}.get_match_lineups", return_value=EMPTY) as feed:
            d = self._get()
            self._get()
        self.assertEqual((d["status"], d["lineups"]), ("upcoming", []))
        self.assertNotIn("lineupsConfirmed", d)
        feed.assert_called_once()  # the empty answer is cached too

    def test_feed_is_not_asked_earlier_than_ninety_minutes_before(self):
        self._match(91)
        with patch(f"{CLIENT}.get_match_lineups", return_value=filled()) as feed:
            d = self._get()
        self.assertEqual(d["lineups"], [])
        feed.assert_not_called()

    def test_feed_down_leaves_the_page_as_it_was(self):
        self._match(30)
        with patch(f"{CLIENT}.get_match_lineups", side_effect=TimeoutError("slow")):
            response = self.client.get("/api/matches/60/")
        self.assertEqual((response.status_code, response.json()["status"], response.json()["lineups"]), (200, "upcoming", []))

    def test_a_failed_request_keeps_the_team_sheets_already_showing(self):
        self._match(30)
        with patch(f"{CLIENT}.get_match_lineups", return_value=filled()):
            first = self._get()
        self.assertEqual(len(first["lineups"]), 26)
        for failure in ({"side_effect": TimeoutError("slow")}, {"return_value": EMPTY}, {"return_value": {}}):
            cache.delete("match-prematch-lineups:60")  # the three-minute answer has run out
            with patch(f"{CLIENT}.get_match_lineups", **failure) as feed:
                d = self._get()
            feed.assert_called_once()
            self.assertEqual((d["lineupsConfirmed"], d["lineups"], d["formations"]), (True, first["lineups"], first["formations"]), failure)
        # A newer good answer replaces them.
        cache.delete("match-prematch-lineups:60")
        changed = filled()
        changed["home_team"]["players"][0]["lastName"] = "Late Change"
        with patch(f"{CLIENT}.get_match_lineups", return_value=changed):
            self.assertEqual(self._get()["lineups"][0]["name"], "First Late Change")

    def test_an_odd_feed_answer_shows_no_line_ups_instead_of_an_error(self):
        # Shapes the feed has not been seen to send before kick-off: a null side,
        # a list instead of an object, players that are not objects.
        self._match(30)
        odd = ({"home_team": None, "away_team": None}, {"home_team": None, "away_team": squad("2", 100)}, [],
               {"home_team": {"players": ["x"]}, "away_team": {"players": None}})
        for answer in odd:
            cache.clear()
            with patch(f"{CLIENT}.get_match_lineups", return_value=answer):
                response = self.client.get("/api/matches/60/")
            self.assertEqual(response.status_code, 200, answer)
            self.assertEqual(response.json()["status"], "upcoming", answer)

    def test_confirmed_line_ups_replace_the_likely_xi_but_keep_team_news(self):
        from ..models import Athlete, MatchLineupPlayer, Team

        villa = Team.objects.create(id=1, code=7, name="Aston Villa", short_name="AVL")
        Team.objects.create(id=2, code=2, name="Leeds", short_name="LEE")
        for n in range(1, 12):
            Athlete.objects.create(id=n, code=n, first_name="P", second_name=str(n), web_name=f"P{n}", team=villa, team_code=7,
                                   element_type=1 if n == 1 else 2 if n < 6 else 3 if n < 10 else 4)
        for g in range(1, 4):
            m = PlMatch.objects.create(season=2026, match_id=f"old{g}", home_team_id="7", away_team_id="99", home_score=1, away_score=0,
                                       details_synced=True, kickoff=timezone.now() - timedelta(days=7 * g))
            MatchLineupPlayer.objects.bulk_create([MatchLineupPlayer(match=m, team_id="7", player_id=str(n), name=f"P{n}", starter=True)
                                                   for n in range(1, 12)])
        self._match(60)
        with patch(f"{CLIENT}.get_match_lineups", return_value=EMPTY):
            before = self._get()
        self.assertEqual(len(before["likelyXI"]["home"]["players"]), 11)  # nothing named yet: the estimate shows
        cache.delete("match-prematch-lineups:60")
        with patch(f"{CLIENT}.get_match_lineups", return_value=filled()):
            d = self._get()
        self.assertEqual((d["lineupsConfirmed"], d["likelyXI"]), (True, None))
        self.assertEqual(d["teamNews"]["home"], {"players": [], "updated": None})

    def test_players_without_a_formation_still_split_into_starters_and_bench(self):
        self._match(45)
        with patch(f"{CLIENT}.get_match_lineups", return_value=filled(formation=False)):
            d = self._get()
        home = [p for p in d["lineups"] if p["team_id"] == "7"]
        self.assertTrue(d["lineupsConfirmed"])
        self.assertEqual(d["formations"], {})
        self.assertEqual(([p["shirt"] for p in home if p["starter"]], [p["shirt"] for p in home if not p["starter"]]),
                         ([str(n) for n in range(1, 12)], ["12", "13"]))
        self.assertEqual({(p["formation_row"], p["formation_col"]) for p in home}, {(None, None)})  # no pitch slots to draw

    def test_a_squad_with_no_way_to_tell_the_eleven_marks_no_starters(self):
        self._match(45)
        feed = filled(formation=False)
        for side in ("home_team", "away_team"):
            for p in feed[side]["players"]:
                p["position"] = "Midfielder"  # thirteen named, none called a substitute
        with patch(f"{CLIENT}.get_match_lineups", return_value=feed):
            d = self._get()
        self.assertEqual((len(d["lineups"]), [p for p in d["lineups"] if p["starter"]]), (26, []))

    def test_delayed_kick_off_keeps_the_team_sheets(self):
        self._match(-45)  # three quarters of an hour late and the feed still says PreMatch
        with patch(f"{CLIENT}.get_match", return_value={"period": "PreMatch", "homeTeam": {"score": None}, "awayTeam": {"score": None}}), \
                patch(f"{CLIENT}.get_match_lineups", return_value=filled()):
            d = self._get()
        self.assertEqual((d["status"], d["lineupsConfirmed"], len(d["lineups"])), ("upcoming", True, 26))


class LiveLineupTests(TestCase):
    def setUp(self):
        cache.clear()
        for tid, name in (("7", "Aston Villa"), ("2", "Leeds United")):
            TeamSeasonStat.objects.create(competition_id=8, season=2026, opta_team_id=tid, name=name, stats={})
        PlMatch.objects.create(season=2026, match_id="61", home_team_id="7", away_team_id="2",
                               kickoff=timezone.now() - timedelta(minutes=70))
        self.events = {
            "homeTeam": {"id": "7", "goals": [], "cards": [{"period": "FirstHalf", "time": "36", "type": "Yellow", "playerId": "3",
                                                             "timestamp": "20261226T130600+0000"}],
                         "subs": [{"period": "SecondHalf", "playerOnId": "12", "playerOffId": "8", "time": "62",
                                   "timestamp": "20261226T135018+0000"}]},
            "awayTeam": {"id": "2", "goals": [], "subs": [],
                         "cards": [{"period": "SecondHalf", "time": "55", "type": "Red", "playerId": "105", "timestamp": "20261226T134300+0000"}]},
        }

    def _get(self, period="SecondHalf", lineups=None, events=None):
        with patch(f"{CLIENT}.get_match", return_value={"period": period, "clock": "64", "homeTeam": {"score": 0}, "awayTeam": {"score": 0}}), \
                patch(f"{CLIENT}.get_match_events", return_value=self.events if events is None else events) as ev, \
                patch(f"{CLIENT}.get_match_lineups", return_value=filled() if lineups is None else lineups) as lu, \
                patch(f"{CLIENT}.get_match_stats", return_value=[]) as st:
            d = self.client.get("/api/matches/61/").json()
            self.calls = (ev.call_count, lu.call_count, st.call_count)
        return d

    def test_live_match_carries_the_eleven_substitutions_and_cards(self):
        d = self._get()
        self.assertEqual((d["status"], d["score"]), ("live", [0, 0]))
        self.assertEqual(d["events"], [
            {"minute": 36, "period": 1, "team_id": "7", "kind": "yellow", "player_name": "First Starter3", "other_player_name": "", "detail": ""},
            {"minute": 55, "period": 2, "team_id": "2", "kind": "red", "player_name": "First Starter5", "other_player_name": "", "detail": ""},
            {"minute": 62, "period": 2, "team_id": "7", "kind": "sub", "player_name": "Geovany Quenda", "other_player_name": "First Starter8", "detail": ""},
        ])
        rows = {p["player_id"]: p for p in d["lineups"]}
        self.assertEqual(len([p for p in d["lineups"] if p["starter"]]), 22)
        self.assertEqual((rows["12"]["minute_on"], rows["8"]["minute_off"], rows["105"]["minute_off"], rows["3"]["minute_off"]), (62, 62, 55, None))
        self.assertEqual(d["teamStats"], {})

    def test_same_three_feed_requests_and_one_minute_cache(self):
        self._get()
        self.assertEqual(self.calls, (1, 1, 1))
        self._get()
        self.assertEqual(self.calls, (0, 0, 0))  # served from the cache

    def test_line_ups_feed_down_keeps_the_score_and_shows_no_line_ups(self):
        with patch(f"{CLIENT}.get_match", return_value={"period": "FirstHalf", "clock": "20", "homeTeam": {"score": 1}, "awayTeam": {"score": 0}}), \
                patch(f"{CLIENT}.get_match_events", return_value=self.events), \
                patch(f"{CLIENT}.get_match_lineups", side_effect=TimeoutError("slow")), patch(f"{CLIENT}.get_match_stats", return_value=[]):
            d = self.client.get("/api/matches/61/").json()
        self.assertEqual((d["status"], d["score"], d["lineups"]), ("live", [1, 0], []))
        self.assertEqual(d["events"], [])  # no names to put to the cards and substitutions, so none are shown

    def test_a_failed_live_request_keeps_the_line_ups_already_showing(self):
        self.assertEqual(len(self._get()["lineups"]), 26)
        cache.delete("match-live-detail:61:v2")  # the one-minute answer has run out
        self.events["homeTeam"]["subs"].append({"period": "SecondHalf", "playerOnId": "13", "playerOffId": "9", "time": "70",
                                                "timestamp": "20261226T135818+0000"})
        with patch(f"{CLIENT}.get_match", return_value={"period": "SecondHalf", "clock": "71", "homeTeam": {"score": 0}, "awayTeam": {"score": 0}}), \
                patch(f"{CLIENT}.get_match_events", return_value=self.events), \
                patch(f"{CLIENT}.get_match_lineups", side_effect=TimeoutError("slow")), patch(f"{CLIENT}.get_match_stats", return_value=[]):
            d = self.client.get("/api/matches/61/").json()
        rows = {p["player_id"]: p for p in d["lineups"]}
        self.assertEqual((len(rows), rows["13"]["minute_on"], rows["9"]["minute_off"]), (26, 70, 70))  # the new substitution is applied
        self.assertEqual([e["player_name"] for e in d["events"] if e["kind"] == "sub"], ["Geovany Quenda", "First Sub13"])

    def test_formation_stays_when_the_team_stats_request_fails(self):
        self.assertEqual(self._get()["formations"], {"7": "4-2-3-1", "2": "4-2-3-1"})

    def test_line_ups_missing_at_full_time_are_asked_for_again_a_minute_later(self):
        # Full time with the line-ups request failing: the answer must not be kept for an hour.
        with patch("etl.services.live_scores.cache.set") as store:
            with patch(f"{CLIENT}.get_match", return_value={"period": "FullTime", "homeTeam": {"score": 0}, "awayTeam": {"score": 0}}), \
                    patch(f"{CLIENT}.get_match_events", return_value=self.events), \
                    patch(f"{CLIENT}.get_match_lineups", side_effect=TimeoutError("slow")), patch(f"{CLIENT}.get_match_stats", return_value=[]):
                self.client.get("/api/matches/61/")
        ttl = {call.args[0]: call.args[2] for call in store.call_args_list}
        self.assertEqual(ttl["match-live-detail:61:v2"], 60)
        # With every request answered it is kept for the hour, as before: also when the
        # feed's answer is empty squads, which is an answer and not a failure.
        for sheets in (filled(), EMPTY):
            cache.clear()
            with patch("etl.services.live_scores.cache.set") as store:
                self._get(period="FullTime", lineups=sheets)
            ttl = {call.args[0]: call.args[2] for call in store.call_args_list}
            self.assertEqual(ttl["match-live-detail:61:v2"], 3600)

    def test_just_finished_match_keeps_them_until_the_nightly_load(self):
        d = self._get(period="FullTime")
        self.assertEqual((d["status"], len(d["lineups"]), len(d["events"]), d["detailsAvailable"]), ("finished", 26, 3, False))
