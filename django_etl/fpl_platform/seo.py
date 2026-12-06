"""Search-engine and link-preview tags for the React app's pages.

The app renders in the browser, so without this every URL would share one
title and no description. spa_index puts the right tags for the requested
page into index.html before sending it, and sitemap_xml lists the pages we
want found.
"""
from __future__ import annotations

import re

from django.conf import settings
from django.http import HttpResponse
from django.utils.html import escape
from django.views.decorators.cache import cache_page

DEFAULT_TITLE = "AeroFPL: Fantasy Premier League stats, fixtures and planner"
DEFAULT_DESCRIPTION = (
    "Fantasy Premier League tools: player stats and prices, a fixture planner, "
    "a transfer planner, team ratings against the top 100 managers, and price changes."
)

# Public pages worth finding in search, with the words people search for.
# Personal pages (watchlist) and internal ones (model lab) are left out.
PAGES = {
    "/": (DEFAULT_TITLE, DEFAULT_DESCRIPTION),
    "/players": (
        "FPL player stats and prices · AeroFPL",
        "Every Fantasy Premier League player with price, points, form and availability.",
    ),
    "/fixtures": (
        "FPL fixture planner and difficulty · AeroFPL",
        "Every Premier League club's fixtures with clean-sheet chances, projected goals and difficulty, "
        "plus the best and worst runs and rotation pairs.",
    ),
    "/matches": (
        "Premier League matches and results · AeroFPL",
        "Premier League results and upcoming matches, with team and player stats for each game.",
    ),
    "/teams": (
        "Premier League teams · AeroFPL",
        "Every Premier League club's season: results, the table and the squad.",
    ),
    "/compare": (
        "Compare FPL players · AeroFPL",
        "Put Fantasy Premier League players side by side: price, points, form and stats.",
    ),
    "/analyse": (
        "Analyse any FPL manager · AeroFPL",
        "Look up any Fantasy Premier League manager to review their season history, squad and gameweek performance.",
    ),
    "/my-team": (
        "My FPL team this week · AeroFPL",
        "Your Fantasy Premier League team for the coming gameweek: fixtures, projected points, "
        "the deadline, bank, free transfers and chips left.",
    ),
    "/planner": (
        "FPL transfer planner · AeroFPL",
        "Plan your Fantasy Premier League transfers and chips for the gameweeks ahead.",
    ),
    "/live": (
        "FPL live points and live mini-league table · AeroFPL",
        "Your Fantasy Premier League points as the games are played, with auto-subs and provisional "
        "bonus, and a live table for your mini-leagues with effective ownership.",
    ),
    "/rate-my-team": (
        "Rate my FPL team · AeroFPL",
        "Your Fantasy Premier League squad's projected points over the next gameweeks, "
        "ranked against the top 100 managers' squads.",
    ),
    "/defcon": (
        "FPL defensive contribution (DEFCON) points · AeroFPL",
        "Which Fantasy Premier League players earn defensive-contribution points most reliably.",
    ),
    "/decision-lab": (
        "FPL transfer decision lab · AeroFPL",
        "Compare every Fantasy Premier League player across expected minutes, scoring chances, fixtures, "
        "value, ownership and multi-gameweek projections.",
    ),
    "/price-monitor": (
        "FPL price changes · AeroFPL",
        "Track Fantasy Premier League price rises and falls.",
    ),
    "/stats": (
        "Premier League player stats explorer · AeroFPL",
        "Sort and filter this season's Premier League player and team stats, with FPL prices.",
    ),
    "/chart-lab": (
        "FPL chart lab · AeroFPL",
        "Build your own charts from Premier League player stats.",
    ),
}

POSITIONS = {1: "goalkeeper", 2: "defender", 3: "midfielder", 4: "forward"}

PLAYER_PATH = re.compile(r"^/players/(\d+)(/report)?$")
TEAM_PATH = re.compile(r"^/teams/([\w-]+)$")


def site_url() -> str:
    return settings.SITE_URL.rstrip("/")


def page_meta(path: str) -> dict:
    """Title, description, canonical URL and whether search engines should index the page."""
    path = path.rstrip("/") or "/"
    if path in PAGES:
        title, description = PAGES[path]
        return {"title": title, "description": description, "canonical": site_url() + path, "index": True}

    m = PLAYER_PATH.match(path)
    if m:
        meta = _player_meta(int(m.group(1)), report=bool(m.group(2)))
        if meta:
            return {**meta, "canonical": site_url() + path, "index": True}

    m = TEAM_PATH.match(path)
    if m:
        meta = _team_meta(m.group(1))
        if meta:
            return {**meta, "canonical": site_url() + path, "index": True}

    # Personal pages, deep links with query state, or ids that do not exist:
    # keep the default tags so link previews still work, but keep them out of search.
    return {"title": DEFAULT_TITLE, "description": DEFAULT_DESCRIPTION, "canonical": None, "index": False}


def _player_meta(player_id: int, report: bool) -> dict | None:
    from etl.models import Athlete

    a = Athlete.objects.select_related("team").filter(id=player_id).first()
    if a is None:
        return None
    name = f"{a.first_name} {a.second_name}".strip() or a.web_name
    club = a.team.name if a.team else ""
    role = POSITIONS.get(a.element_type, "player")
    who = f"{name}, {club} {role}" if club else name
    if report:
        return {
            "title": f"{name} season report · AeroFPL",
            "description": f"{who}: a printable Fantasy Premier League season report.",
        }
    price = f" £{a.now_cost / 10:.1f}m," if a.now_cost else ""
    return {
        "title": f"{name} FPL stats, price and fixtures · AeroFPL",
        "description": f"{who}:{price} Fantasy Premier League points, form, fixtures and every match this season.",
    }


def _team_meta(team_code: str) -> dict | None:
    from etl.models import Team

    if not team_code.isdigit():
        return None
    t = Team.objects.filter(code=int(team_code)).first()
    if t is None:
        return None
    return {
        "title": f"{t.name} fixtures, results and FPL players · AeroFPL",
        "description": f"{t.name}'s Premier League season: results, fixtures, the table and the squad's FPL players.",
    }


def head_tags(meta: dict) -> str:
    """The <title> and meta tags that go between <!--seo--> and <!--/seo--> in index.html."""
    title = escape(meta["title"])
    description = escape(meta["description"])
    image = site_url() + "/icon-512.png"
    tags = [
        f"<title>{title}</title>",
        f'<meta name="description" content="{description}" />',
        '<meta property="og:site_name" content="AeroFPL" />',
        '<meta property="og:type" content="website" />',
        f'<meta property="og:title" content="{title}" />',
        f'<meta property="og:description" content="{description}" />',
        f'<meta property="og:image" content="{image}" />',
        '<meta name="twitter:card" content="summary" />',
    ]
    if meta["canonical"]:
        canonical = escape(meta["canonical"])
        tags.append(f'<link rel="canonical" href="{canonical}" />')
        tags.append(f'<meta property="og:url" content="{canonical}" />')
    if not meta["index"]:
        tags.append('<meta name="robots" content="noindex" />')
    return "\n    ".join(tags)


SEO_BLOCK = re.compile(rb"<!--seo-->.*?<!--/seo-->", re.S)


def inject(html: bytes, path: str) -> bytes:
    """Swap index.html's default tags for the ones that fit this page."""
    block = b"<!--seo-->\n    " + head_tags(page_meta(path)).encode() + b"\n    <!--/seo-->"
    return SEO_BLOCK.sub(lambda _: block, html, count=1)


@cache_page(60 * 60)
def sitemap_xml(request):
    """Every page we want in search: the tool pages, each club and each current player."""
    from etl.models import Athlete, Team

    base = site_url()
    urls = [base + p for p in PAGES]
    urls += [f"{base}/teams/{code}" for code in Team.objects.exclude(code=None).order_by("name").values_list("code", flat=True)]
    urls += [f"{base}/players/{pid}" for pid in Athlete.objects.order_by("id").values_list("id", flat=True)]
    body = "\n".join(f"  <url><loc>{escape(u)}</loc></url>" for u in urls)
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{body}\n</urlset>\n"
    )
    return HttpResponse(xml, content_type="application/xml")
