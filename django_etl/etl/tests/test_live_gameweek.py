from __future__ import annotations

from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from ..models import Athlete, GameweekSummary, Team
from ..services import live_gameweek as live

# A 3-4-3: keeper 1, defenders 2-4, midfielders 5-8, forwards 9-11; bench keeper 12, then 13 DEF, 14 MID, 15 FWD.
POS = {1: 1, 2: 2, 3: 2, 4: 2, 5: 3, 6: 3, 7: 3, 8: 3, 9: 4, 10: 4, 11: 4, 12: 1, 13: 2, 14: 3, 15: 4}


def squad(captain=9, vice=10, chip=None):
    picks = []
    for slot in range(1, 16):
        m = 0 if slot > 11 else 1
        if chip == "bboost":
            m = 1
        if slot == captain:
            m = 3 if chip == "3xc" else 2
        picks.append({"element": slot, "position": slot, "multiplier": m, "is_captain": slot == captain, "is_vice_captain": slot == vice})
    return picks


def states(**over):
    """Everyone played 60 minutes for 2 points unless told otherwise, e.g. p2=(0, "done")."""
    out = {pid: {"points": 2, "minutes": 60, "bonus": 0, "provisional": 0, "status": "done"} for pid in POS}
    for key, (minutes, status) in over.items():
        out[int(key[1:])] = {"points": 2 if minutes else 0, "minutes": minutes, "bonus": 0, "provisional": 0, "status": status}
    return out


class BonusTests(SimpleTestCase):
    def rows(self, *values):
        return [{"element": i, "value": v} for i, v in enumerate(values, start=1)]

    def test_plain_and_tied_bonus(self):
        self.assertEqual(live.bonus_from_bps(self.rows(30, 20, 15, 10)), {1: 3, 2: 2, 3: 1})
        self.assertEqual(live.bonus_from_bps(self.rows(30, 30, 20, 10)), {1: 3, 2: 3, 3: 1})
        self.assertEqual(live.bonus_from_bps(self.rows(30, 20, 20, 10)), {1: 3, 2: 2, 3: 2})
        self.assertEqual(live.bonus_from_bps(self.rows(30, 20, 10, 10)), {1: 3, 2: 2, 3: 1, 4: 1})

    def test_no_provisional_bonus_in_the_first_twenty_minutes(self):
        bps = {"identifier": "bps", "h": [{"element": i, "value": 3} for i in range(1, 12)], "a": []}
        early = {"id": 1, "team_h": 1, "team_a": 2, "started": True, "finished_provisional": False, "minutes": 2, "stats": [bps]}
        self.assertEqual(live.fixture_rows([early])[0]["bonus"], {})

    def test_provisional_only_for_started_games_without_published_bonus(self):
        bps = {"identifier": "bps", "h": [{"element": 1, "value": 30}], "a": [{"element": 2, "value": 20}, {"element": 3, "value": 5}]}
        live_game = {"id": 1, "team_h": 1, "team_a": 2, "started": True, "finished_provisional": False, "minutes": 55, "stats": [bps]}
        settled = {**live_game, "id": 2, "finished_provisional": True,
                   "stats": [bps, {"identifier": "bonus", "h": [{"element": 1, "value": 3}], "a": []}]}
        not_started = {**live_game, "id": 3, "started": False}
        rows = {r["id"]: r for r in live.fixture_rows([live_game, settled, not_started])}
        self.assertEqual(rows[1]["bonus"], {1: 3, 2: 2, 3: 1})
        self.assertEqual((rows[2]["bonus"], rows[2]["done"]), ({}, True))  # already in FPL's points
        self.assertEqual(rows[3]["bonus"], {})

    def test_player_states(self):
        fixtures = [{"id": 1, "h": 1, "a": 2, "started": True, "done": False, "bonus": {10: 2}},
                    {"id": 2, "h": 3, "a": 4, "started": False, "done": False, "bonus": {}},
                    {"id": 3, "h": 1, "a": 5, "started": True, "done": True, "bonus": {}}]
        elements = [{"id": pid, "stats": {"total_points": 5, "minutes": 30, "bonus": 0}} for pid in (10, 20, 30)]
        st = live.player_states(elements, fixtures, {10: 1, 20: 3, 30: 9})
        self.assertEqual((st[10]["points"], st[10]["provisional"], st[10]["status"]), (7, 2, "playing"))  # a double, one still on
        self.assertEqual(st[20]["status"], "to_play")
        self.assertEqual(st[30]["status"], "blank")

    def test_no_provisional_bonus_once_the_live_feed_has_the_real_one(self):
        fixtures = [{"id": 1, "h": 1, "a": 2, "started": True, "done": True, "bonus": {10: 3}}]
        explain = [{"fixture": 1, "stats": [{"identifier": "bonus", "points": 3, "value": 3}]}]
        st = live.player_states([{"id": 10, "stats": {"total_points": 9, "minutes": 90, "bonus": 3}, "explain": explain}], fixtures, {10: 1})
        self.assertEqual((st[10]["points"], st[10]["provisional"]), (9, 0))

    def test_confirmed_bonus_the_live_feed_has_not_caught_up_with(self):
        fixtures = [{"id": 1, "h": 1, "a": 2, "started": True, "done": True, "bonus": {}, "official": {10: 3}}]
        st = live.player_states([{"id": 10, "stats": {"total_points": 6, "minutes": 90, "bonus": 0}, "explain": [{"fixture": 1, "stats": []}]}], fixtures, {10: 1})
        self.assertEqual((st[10]["points"], st[10]["provisional"]), (9, 3))

    def test_games_from_the_live_feed_when_the_club_is_unknown(self):
        fixtures = [{"id": 2, "h": 3, "a": 4, "started": False, "done": False, "bonus": {}}]
        st = live.player_states([{"id": 40, "stats": {"minutes": 0}, "explain": [{"fixture": 2}]}], fixtures, {})
        self.assertEqual(st[40]["status"], "to_play")  # a new signing not yet in our database isn't benched

    def test_double_gameweek_second_game_counts_even_if_the_feed_lists_only_the_first(self):
        fixtures = [{"id": 1, "h": 1, "a": 2, "started": True, "done": True, "bonus": {}},
                    {"id": 2, "h": 3, "a": 1, "started": False, "done": False, "bonus": {}}]
        st = live.player_states([{"id": 50, "stats": {"minutes": 0}, "explain": [{"fixture": 1}]}], fixtures, {50: 1})
        self.assertEqual(st[50]["status"], "to_play")


class AutoSubTests(SimpleTestCase):
    def test_first_bench_player_who_played_comes_on(self):
        r = live.score_team(squad(), None, states(p2=(0, "done")), POS)
        self.assertEqual(r["subs"], [{"out": 2, "in": 13}])
        self.assertEqual(r["points"], 2 * 10 + 4)  # ten scorers at 2, the captain doubled
        self.assertEqual(r["benchPoints"], 6)  # 12, 14 and 15 stay on the bench

    def test_sub_that_breaks_the_formation_is_skipped(self):
        pos = {**POS, 13: 3, 14: 2}  # first outfield sub is a midfielder: three defenders are the minimum
        r = live.score_team(squad(), None, states(p2=(0, "done")), pos)
        self.assertEqual(r["subs"], [{"out": 2, "in": 14}])

    def test_waits_for_a_bench_player_still_to_play(self):
        r = live.score_team(squad(), None, states(p2=(0, "done"), p13=(0, "to_play")), POS)
        self.assertEqual((r["subs"], r["waiting"]), ([], [{"out": 2, "in": 13}]))
        self.assertEqual(r["playersLeft"], 1)

    def test_later_subs_go_ahead_while_an_earlier_one_waits(self):
        # 2 and 5 didn't play; 13 is still to play, 14 played: 14 comes on whatever 13 does.
        r = live.score_team(squad(), None, states(p2=(0, "done"), p5=(0, "done"), p13=(0, "to_play")), POS)
        self.assertEqual((r["subs"], r["waiting"], r["playersLeft"]), ([{"out": 5, "in": 14}], [{"out": 2, "in": 13}], 1))

    def test_bench_player_who_did_not_play_is_passed_over(self):
        r = live.score_team(squad(), None, states(p5=(0, "done"), p13=(0, "done")), POS)
        self.assertEqual(r["subs"], [{"out": 5, "in": 14}])

    def test_keeper_only_for_keeper(self):
        r = live.score_team(squad(), None, states(p1=(0, "done"), p5=(0, "blank")), POS)
        self.assertEqual(r["subs"], [{"out": 1, "in": 12}, {"out": 5, "in": 13}])

    def test_no_sub_while_the_starter_may_still_play(self):
        r = live.score_team(squad(), None, states(p2=(0, "playing")), POS)
        self.assertEqual((r["subs"], r["playersLeft"]), ([], 1))

    def test_vice_takes_the_armband(self):
        r = live.score_team(squad(chip="3xc"), "3xc", states(p9=(0, "done"), p13=(0, "done"), p14=(0, "done"), p15=(0, "done")), POS)
        by = {p["id"]: p for p in r["players"]}
        self.assertEqual((by[10]["multiplier"], by[9]["multiplier"], r["captainPlayed"]), (3, 1, False))

    def test_waiting_keeper_sub_does_not_hold_up_outfield_subs(self):
        r = live.score_team(squad(), None, states(p1=(0, "done"), p12=(0, "to_play"), p5=(0, "done")), POS)
        self.assertEqual((r["subs"], r["waiting"]), ([{"out": 5, "in": 13}], [{"out": 1, "in": 12}]))

    def test_vice_takes_the_armband_with_bench_boost(self):
        r = live.score_team(squad(chip="bboost"), "bboost", states(p9=(0, "done")), POS)
        by = {p["id"]: p for p in r["players"]}
        self.assertEqual((by[10]["multiplier"], by[9]["multiplier"]), (2, 1))

    def test_vice_armband_follows_the_chip_not_the_captains_pick(self):
        picks = squad(chip="3xc")
        picks[8]["multiplier"] = 0  # FPL's picks after it has applied its own subs
        r = live.score_team(picks, "3xc", states(p9=(0, "done"), p13=(0, "done"), p14=(0, "done"), p15=(0, "done")), POS)
        self.assertEqual(next(p for p in r["players"] if p["id"] == 10)["multiplier"], 3)

    def test_bench_boost_counts_everyone_and_makes_no_subs(self):
        r = live.score_team(squad(chip="bboost"), "bboost", states(p2=(0, "done")), POS, hits=4)
        self.assertEqual((r["subs"], r["gross"], r["points"], r["benchPoints"]), ([], 2 * 14 + 2, 26, 0))


class FplSubsUndoneTests(SimpleTestCase):
    def test_picks_after_fpl_applied_its_subs_are_put_back(self):
        # FPL brought 13 on for 2 and moved the armband: its picks now show 13 in slot 2.
        raw = {"active_chip": None, "automatic_subs": [{"element_in": 13, "element_out": 2}],
               "picks": [dict(p) for p in squad()]}
        by = {p["element"]: p for p in raw["picks"]}
        by[13]["position"], by[2]["position"] = 2, 13
        by[13]["multiplier"], by[2]["multiplier"] = 1, 0
        back = {p["element"]: p for p in live._undo_fpl_subs(raw)}
        self.assertEqual((back[2]["position"], back[2]["multiplier"], back[13]["position"], back[13]["multiplier"]), (2, 1, 13, 0))
        self.assertEqual(back[9]["multiplier"], 2)


class FakeFPL:
    def __init__(self, timeout=10):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return None

    def get_fixtures(self, gw):
        return [{"id": 1, "team_h": 1, "team_a": 2, "team_h_score": 1, "team_a_score": 0, "started": True,
                 "finished": False, "finished_provisional": False, "minutes": 70, "kickoff_time": "2026-12-06T14:00:00Z",
                 "stats": [{"identifier": "bps", "h": [{"element": 9, "value": 40}], "a": [{"element": 104, "value": 20}]}]}]

    def get_event_live(self, gw):
        return {"elements": [{"id": pid, "stats": {"total_points": 2, "minutes": 70, "bonus": 0}} for pid in list(range(1, 16)) + [101, 104]]}

    def get_manager_picks(self, entry, gw):
        picks = squad(captain=9) if entry in (1, 3) else [dict(p, element=p["element"] + 100 if p["element"] == 4 else p["element"]) for p in squad(captain=1)]
        return {"active_chip": None, "picks": picks,
                # FPL's season total has the hit taken off already; its gameweek points don't.
                "entry_history": {"total_points": 900 + entry + 10 - (4 if entry == 2 else 0), "points": 10, "event_transfers_cost": 4 if entry == 2 else 0}}

    def get_manager_info(self, entry):
        return {"name": f"Team {entry}", "leagues": {"classic": [{"id": 55, "league_type": "x"}, {"id": 314, "league_type": "s"}]}}

    def get_league_standings(self, league_id):
        # Team 2 joined late: FPL lists it under new entries until the league is next scored.
        return {"league": {"name": "Friends"}, "standings": {"has_next": False, "results": [{"entry": 1, "entry_name": "Team 1"}]},
                "new_entries": {"results": [{"entry": 2, "entry_name": "Team 2"}]}}


class LivePayloadTests(TestCase):
    def setUp(self):
        cache.clear()
        now = timezone.now()
        GameweekSummary.objects.create(season=2026, gameweek=14, deadline_time=now - timedelta(days=1))
        GameweekSummary.objects.create(season=2026, gameweek=15, deadline_time=now + timedelta(days=6))
        home = Team.objects.create(id=1, code=3, name="Arsenal", short_name="ARS")
        away = Team.objects.create(id=2, code=8, name="Chelsea", short_name="CHE")
        for pid, pos in list(POS.items()) + [(104, 2)]:
            Athlete.objects.create(id=pid, code=1000 + pid, web_name=f"P{pid}", team=home if pid != 104 else away, element_type=pos)

    @mock.patch.object(live, "FPLClient", FakeFPL)
    def test_manager_live(self):
        d = live.manager_live(1)
        self.assertEqual((d["gameweek"]["id"], d["gameweek"]["games"]["playing"], d["manager"]["team"]), (14, 1, "Team 1"))
        cap = next(p for p in d["players"] if p["id"] == 9)
        self.assertEqual((cap["points"], cap["provisional"], cap["counted"]), (5, 3, 10))
        self.assertEqual(cap["games"][0]["opp"], "CHE")
        self.assertEqual(d["total"], 901 + d["points"])
        self.assertEqual(d["playersLeft"], 11)

    @mock.patch.object(live, "FPLClient", FakeFPL)
    def test_league_live_with_you_outside_the_page(self):
        d = live.league_live(55, 3)
        rows = {r["entry"]: r for r in d["rows"]}
        self.assertEqual((rows[1]["liveRank"], rows[2]["liveRank"], rows[2]["hits"]), (1, 2, 4))
        self.assertTrue(rows[3]["outside"] and rows[3]["you"])
        self.assertEqual(rows[1]["captainName"], "P9")
        # Team 2 has P104 where you (entry 3) have P4: a league threat you don't own.
        self.assertIn(104, [s["id"] for s in d["hurting"]])
        self.assertNotIn("_mults", rows[1])
        self.assertEqual(rows[2]["before"], 902)  # the hit counts once, in this gameweek's score

    @mock.patch.object(live, "FPLClient", FakeFPL)
    def test_snapshot_is_rebuilt_once_the_minute_is_up(self):
        first = live.live_snapshot(14)
        cache.delete("live:gw:14:v2")  # the one-minute copy expires; the long-lived stale one stays
        second = live.live_snapshot(14)
        self.assertNotEqual(first["at"], second["at"])
        self.assertIsNone(cache.get("live:gw:14:v2:building"))

    @mock.patch.object(live, "FPLClient", FakeFPL)
    def test_league_that_started_late_ranks_on_its_own_points(self):
        class LateLeague(FakeFPL):
            def get_league_standings(self, league_id):
                return {**super().get_league_standings(league_id), "league": {"name": "Late", "start_event": 10}}

            def get_manager_history(self, entry):
                # Team 1 had 200 more points than team 2 before gameweek 10.
                return {"current": [{"event": 9, "total_points": 500 if entry == 1 else 300}]}

        with mock.patch.object(live, "FPLClient", LateLeague):
            rows = {r["entry"]: r for r in live.league_live(55, 3)["rows"]}
        self.assertEqual((rows[1]["before"], rows[2]["before"]), (901 - 500, 902 - 300))
        self.assertEqual((rows[2]["liveRank"], rows[1]["liveRank"]), (1, 2))

    def test_league_not_started_yet(self):
        class Future(FakeFPL):
            def get_league_standings(self, league_id):
                return {**super().get_league_standings(league_id), "league": {"name": "Next", "start_event": 15}}

        with mock.patch.object(live, "FPLClient", Future), self.assertRaises(live.LeagueNotStarted):
            live.league_live(55, 3)

    @mock.patch.object(live, "FPLClient", FakeFPL)
    def test_player_missing_from_the_live_feed_isnt_taken_for_a_blank(self):
        class Gappy(FakeFPL):
            def get_event_live(self, gw):
                d = super().get_event_live(gw)
                d["elements"] = [e for e in d["elements"] if e["id"] != 2]
                return d

        with mock.patch.object(live, "FPLClient", Gappy):
            d = live.manager_live(1)
        two = next(p for p in d["players"] if p["id"] == 2)
        self.assertEqual((two["status"], two["subOut"]), ("playing", False))

    @mock.patch.object(live, "FPLClient", FakeFPL)
    def test_second_cold_league_shows_what_is_cached_and_fills_in_later(self):
        live.manager_picks(1, 14)  # team 1 is cached; the others aren't
        live._cold_builds.acquire()  # another cold league is being built
        try:
            d = live.league_live(55, 3)
        finally:
            live._cold_builds.release()
        # Your own team is still fetched (one request); team 2 waits for the next refresh.
        self.assertEqual(([r["entry"] for r in d["rows"]], d["missing"], d["pending"], d["youMissing"]), ([1, 3], 0, 1, False))
        self.assertEqual(len(live.league_live(55, 3)["rows"]), 3)  # next refresh fills in


    @mock.patch.object(live, "FPLClient", FakeFPL)
    def test_league_must_be_one_of_yours(self):
        with self.assertRaises(live.NotInLeague):
            live.league_live(99, 3)
        with self.assertRaises(live.NotInLeague):  # public leagues are too big to fetch
            live.league_live(314, 3)
