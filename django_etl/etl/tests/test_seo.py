import tempfile
from pathlib import Path

from django.core.cache import cache
from django.test import TestCase, override_settings

from etl.models import Athlete, Team

INDEX = """<!doctype html><html><head>
    <!--seo-->
    <title>Default</title>
    <!--/seo-->
</head><body><div id="root"></div></body></html>"""


@override_settings(SITE_URL="https://aerofpl.net")
class SeoTagTests(TestCase):
    def setUp(self):
        cache.clear()
        self.tmp = tempfile.TemporaryDirectory()
        self.dist = Path(self.tmp.name)
        (self.dist / "index.html").write_text(INDEX)
        Team.objects.create(id=12, code=14, name="Liverpool", short_name="LIV")
        Athlete.objects.create(id=381, code=118748, first_name="Mohamed", second_name="Salah",
                               web_name="M.Salah", team_id=12, team_code=14, element_type=3, now_cost=145)

    def tearDown(self):
        self.tmp.cleanup()

    def get(self, path):
        with override_settings(FRONTEND_DIST=self.dist):
            r = self.client.get(path)
        self.assertEqual(r.status_code, 200, path)
        return r.content.decode()

    def test_tool_page_gets_its_own_title_description_and_canonical(self):
        html = self.get("/fixtures")
        self.assertIn("<title>FPL fixture planner and difficulty · AeroFPL</title>", html)
        self.assertIn('<meta name="description" content="Every Premier League club', html)
        self.assertIn('<link rel="canonical" href="https://aerofpl.net/fixtures" />', html)
        self.assertNotIn("noindex", html)
        self.assertNotIn("<title>Default</title>", html)

    def test_player_page_names_the_player_club_role_and_price(self):
        html = self.get("/players/381")
        self.assertIn("<title>Mohamed Salah FPL stats, price and fixtures · AeroFPL</title>", html)
        self.assertIn("Mohamed Salah, Liverpool midfielder: £14.5m,", html)
        self.assertIn('href="https://aerofpl.net/players/381"', html)

    def test_season_report_and_team_pages(self):
        self.assertIn("<title>Mohamed Salah season report · AeroFPL</title>", self.get("/players/381/report"))
        self.assertIn("<title>Liverpool fixtures, results and FPL players · AeroFPL</title>", self.get("/teams/14"))

    def test_unknown_and_personal_pages_are_kept_out_of_search(self):
        for path in ("/players/999999", "/teams/999", "/watchlist", "/no-such-page"):
            html = self.get(path)
            self.assertIn('<meta name="robots" content="noindex" />', html, path)
            self.assertNotIn("canonical", html, path)

    def test_names_are_html_escaped(self):
        Athlete.objects.filter(id=381).update(second_name='Salah"><script>x</script>')
        html = self.get("/players/381")
        self.assertNotIn("<script>x</script>", html)
        self.assertIn("&lt;script&gt;", html)

    def test_sitemap_lists_pages_clubs_and_players(self):
        r = self.client.get("/sitemap.xml")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/xml")
        body = r.content.decode()
        for url in ("https://aerofpl.net/", "https://aerofpl.net/fixtures",
                    "https://aerofpl.net/teams/14", "https://aerofpl.net/players/381"):
            self.assertIn(f"<loc>{url}</loc>", body)
        self.assertNotIn("/watchlist", body)
