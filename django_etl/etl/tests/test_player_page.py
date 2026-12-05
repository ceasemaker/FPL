"""The Player page's "How he compares" must read the same numbers as the stat sheet."""
from django.core.cache import cache
from django.test import TestCase

from etl.models import GameweekHistory, PlayerSeasonStat, PlMatch
from etl.services.player_page import _compare

SEASON = 2025
MINUTES = 900


def _forward(code: int, *, classic: dict | None, sdp: dict | None) -> None:
    GameweekHistory.objects.create(
        season=SEASON, gameweek=1, code=code, element=code, web_name=f"P{code}", team_code=1, position=4,
        minutes=MINUTES, expected_goals=5.0, expected_assists=1.0, total_points=60,
    )
    # classic first, sdp second: the sdp row (no box stats) is the one a
    # last-row-wins read would keep.
    for source, stats in ((PlayerSeasonStat.SOURCE_CLASSIC, classic), (PlayerSeasonStat.SOURCE_SDP, sdp)):
        if stats is not None:
            PlayerSeasonStat.objects.create(
                source=source, competition_id=PlMatch.PREMIER_LEAGUE, season=SEASON,
                opta_player_id=str(code), name=f"P{code}", stats=stats,
            )


class PlayerCompareTests(TestCase):
    def setUp(self):
        cache.clear()
        # Eleven forwards with both feeds; box shots 10, 20, ... 110 per season.
        for i in range(1, 12):
            _forward(
                1000 + i,
                classic={"mins_played": MINUTES, "total_scoring_att": 20 * i, "attempts_ibox": 10 * i,
                         "touches_in_opp_box": 30 * i},
                sdp={"timePlayed": MINUTES, "totalScoringAtt": 20 * i, "expectedGoals": 5.0},
            )
        # One forward with only the sdp feed: we have no box numbers for him.
        _forward(2000, classic=None, sdp={"timePlayed": MINUTES, "totalScoringAtt": 40, "expectedGoals": 5.0})

    def tearDown(self):
        cache.clear()

    def _rows(self, code: int) -> dict:
        return {r["key"]: r for r in _compare(code, 4, SEASON)["rows"]}

    def test_box_stats_come_from_the_classic_row_when_both_feeds_exist(self):
        rows = self._rows(1011)  # the top forward: 110 box shots, 330 box touches in 900 minutes
        self.assertEqual(rows["boxShots"]["value"], 11.0)
        self.assertEqual(rows["boxTouches"]["value"], 33.0)
        self.assertEqual(rows["boxShots"]["pct"], 100)
        self.assertEqual(rows["boxTouches"]["pct"], 100)

    def test_missing_stat_is_not_available_not_zero(self):
        rows = self._rows(2000)
        for key in ("boxShots", "boxTouches"):
            self.assertIsNone(rows[key]["value"], key)
            self.assertIsNone(rows[key]["pct"], key)
        # What we do have for him is still compared.
        self.assertEqual(rows["shots"]["value"], 4.0)
        self.assertIsNotNone(rows["shots"]["pct"])

    def test_missing_stat_is_left_out_of_everyone_elses_percentile(self):
        # Pool of 11 with box shots, not 12: the lowest is better than 0%, not
        # beaten by a phantom 0.0.
        rows = self._rows(1001)
        self.assertEqual(rows["boxShots"]["value"], 1.0)
        self.assertEqual(rows["boxShots"]["pct"], 0)

    def test_classic_wins_a_shared_key_whatever_the_row_order(self):
        # Re-create the sdp row so it is the newest, with a clashing key.
        PlayerSeasonStat.objects.filter(opta_player_id="1011", source=PlayerSeasonStat.SOURCE_SDP).delete()
        PlayerSeasonStat.objects.create(
            source=PlayerSeasonStat.SOURCE_SDP, competition_id=PlMatch.PREMIER_LEAGUE, season=SEASON,
            opta_player_id="1011", name="P1011", stats={"timePlayed": MINUTES, "attempts_ibox": 1})
        self.assertEqual(self._rows(1011)["boxShots"]["value"], 11.0)

    def test_too_few_peers_shows_the_value_without_a_percentile(self):
        # Only the sdp-only forward and nobody else lacks box stats, so drop
        # nine classic rows: three forwards keep box shots, too few to rank.
        PlayerSeasonStat.objects.filter(source=PlayerSeasonStat.SOURCE_CLASSIC,
                                        opta_player_id__in=[str(1000 + i) for i in range(1, 10)]).delete()
        row = self._rows(1011)["boxShots"]
        self.assertEqual(row["value"], 11.0)
        self.assertIsNone(row["pct"])
