# AeroFPL structure proposal (5 Dec 2026)

Status: confirmed by the owner on 5 Dec 2026 (Stats Explorer kept as its own nav item). No app code changes.

## 1. The nav: seven items

| Nav item | What it's for | Today's routes that live here |
|---|---|---|
| **Home** | Answer "what do I need to do before the deadline?" | `/` |
| **Matches** | Every fixture, result and match page; fixture runs | `/matches`, `/matches/:id`, `/matches/fixture/:id`, `/fixtures` (becomes a "Fixture runs" view inside Matches; old link redirects) |
| **Players** | Find, sort, compare and follow players | `/players`, `/players/:id`, `/players/:id/report` (season report becomes a section of the player page), `/compare` (a Compare mode), `/watchlist` (a "Watching" filter), `/team-news` (already redirects to flagged players), `/price-monitor` (a "Price changes" view), `/defcon` (a saved "Defensive points" view) |
| **Stats Explorer** | The owner's favourite: the full player table with custom columns and shareable views, kept as its own place, unchanged in function | `/stats` |
| **Teams** | League table and each club's page | `/teams`, `/teams/:id` |
| **My team** | Your squad: this week, plans, rating, season | `/planner`, `/rate-my-team`, `/analyse` (`/analyze` already redirects) |
| **Labs** | Experimental tools, clearly labelled as such | `/chart-lab`, `/model-lab`, `/decision-lab` (until its transfer suggestions are fixed and folded into My team; `/optimize` keeps redirecting to it) |

Nothing is deleted outright: every old URL keeps working as a redirect, so shared links survive.

Stats Explorer stays its own nav item (owner's decision, 5 Dec), moved up from the "minor" group. Players keeps a simple searchable list with views for Cards, Compare, Price changes and Watching.

Retired as separate pages: Watchlist, Price Monitor, DEFCON, Compare, Rate my team, Analyse Manager, Fixtures, Season report. Their content survives as views or sections of the seven.

## 2. How "My team" merges three tools

Today, Transfer planner, Rate my team and Analyse Manager each ask for your FPL ID and each show a slice of the same squad. Decision Lab is a fourth.

My team asks for your FPL ID once (remembered in this browser; still no accounts) and has four tabs:

1. **This week** (default): your squad on the pitch, with your flagged players, players at risk of a price drop, and your captain choice at the top. This is the "my squad" deadline view the review found missing.
2. **Plan**: today's Transfer planner, unchanged in function (multi-week transfers, players who face each other, reset).
3. **Rating**: today's Rate my team score and its reasons.
4. **Season**: today's Analyse Manager (rank and points history, gameweek by gameweek).

Decision Lab stays in Labs until its numbers are fixed (another session is on it). When it is trustworthy, its suggestions become a "Suggest transfers" button inside Plan, and the Labs entry goes.

## 3. Home, top to bottom, with 60 minutes to the deadline

1. **Deadline band.** "Gameweek 15 deadline in 58 min" with the local date and time, a live countdown, and one button: "Check my team" (or "Add my team" if no ID is saved). One quiet line under it says how fresh the data is. On a phone this band is the first thing on screen and stays pinned, compact, as you scroll.
2. **Flagged players in popular squads.** Injured, doubtful or suspended players, ordered by how many managers own them: name, club, chance of playing, the news line, ownership. If you've saved your FPL ID, your own players are marked.
3. **Likely price risers tonight** (and a short line of likely fallers), labelled "Estimate", with how close each is to changing.
4. **Captain picks.** What the Top 100 managers are captaining (a plain ranked list of facts), beside the model's pick, which stays live and labelled **Experimental** with its track record line.

Everything else sits below, quieter:

5. Coming up: the next few days' matches (from the Matches calendar).
6. Top 100 team on a pitch.
7. Best fixture runs for the next five gameweeks.
8. Players in form for their price.

Dropped from Home: the "Gameweek pulse" and "Elite signals" panels (their useful parts move into captain picks and the Top 100 team) and the "FPL Command Centre" title.

After the deadline passes, the band turns into "Gameweek 15 is live" with today's matches, and the deadline answers step down until the next gameweek opens.
