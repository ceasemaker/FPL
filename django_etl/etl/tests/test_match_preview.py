from __future__ import annotations

from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from ..models import Athlete, MatchLineupPlayer, PlMatch, Team, TeamSeasonStat


class MatchPreviewTests(TestCase):
    """Team news and the Likely XI on an upcoming match (/api/matches/<id>/)."""

    def setUp(self):
        cache.clear()
        self.now = timezone.now()
        TeamSeasonStat.objects.create(competition_id=8, season=2026, opta_team_id="2", name="Leeds United", stats={})
        TeamSeasonStat.objects.create(competition_id=8, season=2026, opta_team_id="7", name="Aston Villa", stats={})
        self.villa = Team.objects.create(id=1, code=7, name="Aston Villa", short_name="AVL")
        self.leeds = Team.objects.create(id=2, code=2, name="Leeds", short_name="LEE")
        self.next_id = 100
        # Villa: a keeper and twelve outfield players, codes 1..13.
        self.squad = {}
        for code, pos in [(1, 1)] + [(c, 2) for c in range(2, 6)] + [(c, 3) for c in range(6, 10)] + [(c, 4) for c in range(10, 14)]:
            self.squad[code] = self._player(self.villa, code, pos)
        self._player(self.leeds, 500, 3)
        self.match = PlMatch.objects.create(season=2026, match_id="50", home_team_id="7", away_team_id="2", matchweek=17,
                                            kickoff=self.now + timedelta(days=1))

    def _player(self, team, code, pos, **extra):
        self.next_id += 1
        return Athlete.objects.create(id=self.next_id, code=code, first_name="P", second_name=str(code), web_name=f"P{code}",
                                      element_type=pos, team=team, team_code=team.code, **extra)

    def _game(self, n, starters, club="7", season=2026, competition_id=8):
        m = PlMatch.objects.create(season=season, match_id=f"g{club}-{season}-{competition_id}-{n}", home_team_id=club, away_team_id="99",
                                   competition_id=competition_id, home_score=1, away_score=0, details_synced=True,
                                   kickoff=self.now - timedelta(days=7 * n))
        MatchLineupPlayer.objects.bulk_create(
            [MatchLineupPlayer(match=m, team_id=club, player_id=str(c), name=f"P{c}", starter=True) for c in starters])
        return m

    def _get(self, match_id="50"):
        return self.client.get(f"/api/matches/{match_id}/").json()

    # ---------------------------------------------------------------- names

    def test_club_keeps_its_fpl_name(self):
        d = self._get()
        self.assertEqual((d["home"]["name"], d["away"]["name"], d["away"]["short"]), ("Aston Villa", "Leeds", "LEE"))

    # ---------------------------------------------------------------- team news

    def test_team_news_lists_flagged_players_most_serious_first(self):
        added = self.now - timedelta(days=2)
        for code, status, chance, news, when in (
                (2, "d", 75, "Knock - 75% chance of playing", added - timedelta(days=1)),
                (3, "i", 0, "Hamstring injury - Expected back 2 Jan", added),
                (4, "s", 0, "Suspended until 2 Jan", None),
                (5, "u", 0, "Has joined Getafe on loan", added + timedelta(days=1)),  # a departure, not team news
                (6, "d", 25, "Illness - 25% chance of playing", None)):
            Athlete.objects.filter(code=code).update(status=status, chance_of_playing_next_round=chance, news=news, news_added=when)
        Athlete.objects.filter(code=7).update(status="a")
        news = self._get()["teamNews"]
        self.assertEqual([(p["name"], p["status"], p["chance"]) for p in news["home"]["players"]],
                         [("P3", "i", 0), ("P4", "s", 0), ("P6", "d", 25), ("P2", "d", 75)])
        first = news["home"]["players"][0]
        self.assertEqual((first["fplId"], first["position"], first["news"]),
                         (self.squad[3].id, "DEF", "Hamstring injury - Expected back 2 Jan"))
        self.assertEqual(news["home"]["updated"], added.isoformat())
        # Leeds are in FPL with nobody flagged: an empty list, not a missing club.
        self.assertEqual(news["away"], {"players": [], "updated": None})

    def test_club_outside_fpl_has_no_team_news(self):
        PlMatch.objects.create(season=2026, match_id="51", competition_id=1, competition_name="FA Cup", home_team_id="7",
                               away_team_id="3000", away_team_name="Wrexham", kickoff=self.now + timedelta(days=2))
        d = self._get("51")
        self.assertEqual(d["teamNews"]["home"], {"players": [], "updated": None})
        self.assertIsNone(d["teamNews"]["away"])
        self.assertIsNone(d["likelyXI"])  # league matches only

    def test_no_preview_for_finished_or_distant_matches(self):
        Athlete.objects.filter(code=3).update(status="i", chance_of_playing_next_round=0, news="Hamstring injury")
        for n in range(1, 6):
            self._game(n, range(1, 12))
        PlMatch.objects.create(season=2026, match_id="52", home_team_id="7", away_team_id="2", kickoff=self.now + timedelta(days=40))
        PlMatch.objects.create(season=2026, match_id="53", home_team_id="2", away_team_id="7", kickoff=self.now - timedelta(days=30),
                               home_score=1, away_score=1)
        PlMatch.objects.create(season=2026, match_id="54", home_team_id="7", away_team_id="2", kickoff=None)
        for match_id in ("52", "53", "54"):
            d = self._get(match_id)
            self.assertIsNone(d["teamNews"], match_id)
            self.assertIsNone(d["likelyXI"], match_id)
        self.assertIsNotNone(self._get("50")["teamNews"])

    # ---------------------------------------------------------------- likely XI

    def test_likely_xi_is_the_most_regular_starters_without_the_unavailable(self):
        # P1..P10 start all five; P11 four; P12 one; P13 never.
        for n in range(1, 6):
            self._game(n, [*range(1, 11), 11 if n > 1 else 12])
        self._game(6, [*range(1, 10), 12, 13])  # a sixth game back: outside the window
        self._game(1, [*range(1, 10), 12, 13], competition_id=1)  # a cup game: not counted
        xi = self._get()["likelyXI"]["home"]
        self.assertEqual(xi["games"], 5)
        self.assertEqual([(p["name"], p["position"], p["starts"]) for p in xi["players"]],
                         [("P1", "GK", 5), ("P2", "DEF", 5), ("P3", "DEF", 5), ("P4", "DEF", 5), ("P5", "DEF", 5),
                          ("P6", "MID", 5), ("P7", "MID", 5), ("P8", "MID", 5), ("P9", "MID", 5), ("P10", "FWD", 5), ("P11", "FWD", 4)])

        # An injured regular drops out for the next most regular starter; a doubtful one stays, marked.
        Athlete.objects.filter(code=10).update(status="i", chance_of_playing_next_round=0)
        Athlete.objects.filter(code=6).update(status="d", chance_of_playing_next_round=50)
        cache.clear()
        players = self._get()["likelyXI"]["home"]["players"]
        names = [p["name"] for p in players]
        self.assertNotIn("P10", names)
        self.assertIn("P12", names)
        self.assertEqual(len(players), 11)
        self.assertEqual([(p["status"], p["chance"]) for p in players if p["name"] == "P6"], [("d", 50)])
        self.assertEqual([(p["status"], p["chance"]) for p in players if p["name"] == "P7"], [(None, None)])

    def test_every_kind_of_unavailable_is_left_out_of_the_xi(self):
        for n in range(1, 6):
            self._game(n, [*range(1, 11), 11 if n > 1 else 12])
        for code, status, chance in ((2, "n", None), (3, "d", 0), (4, "u", 0)):
            Athlete.objects.filter(code=code).update(status=status, chance_of_playing_next_round=chance)
            cache.clear()
            # Eleven regulars and P12 as the only cover: one out still leaves an eleven, without him.
            names = [p["name"] for p in self._get()["likelyXI"]["home"]["players"]]
            self.assertEqual((len(names), f"P{code}" in names, "P12" in names), (11, False, True), status)
            Athlete.objects.filter(code=code).update(status="a", chance_of_playing_next_round=None)

    def test_likely_xi_keeps_a_shape_a_team_can_play(self):
        # The four forwards (P10..P13) start once each, every defender and midfielder five times,
        # with two more regular midfielders: by starts alone the ten outfield players have no forward.
        self._player(self.villa, 20, 3)
        self._player(self.villa, 21, 3)
        for n in range(1, 6):
            self._game(n, [1, 2, 3, 4, 5, 6, 7, 8, 9, 20, 21] if n > 1 else [1, 2, 3, 4, 5, 6, 10, 11, 12, 13, 20])
        players = self._get()["likelyXI"]["home"]["players"]
        count = lambda pos: sum(1 for p in players if p["position"] == pos)
        self.assertEqual((count("GK"), count("DEF"), count("MID"), count("FWD")), (1, 4, 5, 1))
        self.assertEqual(players[-1]["name"], "P10")  # forwards level on starts: by name
        # No forward available at all: no estimate rather than a team without one.
        Athlete.objects.filter(code__in=[10, 11, 12, 13]).update(status="i")
        cache.clear()
        self.assertIsNone(self._get()["likelyXI"])

    def test_fpl_managers_are_not_team_news(self):
        self._player(self.villa, 900, 5, status="i", news="Not a player")
        self.assertEqual(self._get()["teamNews"]["home"]["players"], [])

    def test_preview_cached_before_kick_off_is_dropped_once_it_passes(self):
        from unittest.mock import patch

        Athlete.objects.filter(code=3).update(status="i", chance_of_playing_next_round=0)
        self.assertEqual(len(self._get()["teamNews"]["home"]["players"]), 1)  # now cached
        later = self.now + timedelta(days=1, minutes=5)
        with patch("etl.services.match_page.timezone.now", return_value=later), \
                patch("etl.services.match_page.live_state", return_value=None):
            d = self._get()
        self.assertEqual((d["status"], d["teamNews"], d["likelyXI"]), ("upcoming", None, None))

    def test_no_likely_xi_from_too_little(self):
        # Two league games this season (and five last season, which must not count).
        for n in (1, 2):
            self._game(n, range(1, 12))
        for n in range(30, 35):
            self._game(n, range(1, 12), season=2025)
        self.assertIsNone(self._get()["likelyXI"])

        # A third game makes an estimate possible; Leeds still have none.
        self._game(3, range(1, 12))
        cache.clear()
        xi = self._get()["likelyXI"]
        self.assertEqual((xi["home"]["games"], len(xi["home"]["players"])), (3, 11))
        self.assertIsNone(xi["away"])

        # Too many regulars out to name eleven: nothing, rather than a short team.
        Athlete.objects.filter(code__in=[10, 11]).update(status="s", chance_of_playing_next_round=0)
        cache.clear()
        self.assertIsNone(self._get()["likelyXI"])

    def test_likely_xi_leaves_out_players_who_left_and_needs_a_keeper(self):
        for n in range(1, 6):
            self._game(n, range(1, 12))
        Athlete.objects.filter(code=11).update(team=self.leeds, team_code=2)  # sold to Leeds
        Athlete.objects.filter(code=12).update(status="a")
        MatchLineupPlayer.objects.filter(match__match_id="g7-2026-8-1", player_id="11").update(player_id="12")
        players = self._get()["likelyXI"]["home"]["players"]
        self.assertEqual([p["name"] for p in players][-1], "P12")
        self.assertNotIn("P11", [p["name"] for p in players])
        # The only keeper with a start is out: no estimate.
        Athlete.objects.filter(code=1).update(status="i", chance_of_playing_next_round=0)
        cache.clear()
        self.assertIsNone(self._get()["likelyXI"])

    def test_preview_costs_a_handful_of_queries(self):
        from ..services import match_preview

        for n in range(1, 6):
            self._game(n, range(1, 12))
        with self.assertNumQueries(4):  # squads, each club's recent games, Villa's line-ups (Leeds have no games)
            match_preview.build(self.match)
