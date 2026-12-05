---
version: 1
slug: "frontend-src-pages-homepage-tsx"
primary_target: "frontend/src/pages/HomePage.tsx"
related_targets: ["frontend/src/pages/PlayerPage.tsx"]
---

# Home (and the app-wide world)

Scope: Home (route `/`), the first surface of the new world, plus the Player page as its second proof. Mode: Operate. Desktop and phone designed equally. Mocks: `.impeccable/mocks/the-pink/home.html` and `player.html`; structure in `.impeccable/shape/2026-12-05-structure.md`.

Audience and job: an engaged FPL manager with about an hour to the deadline. They must learn how long is left, whether their players or popular players are flagged, who is likely to rise or fall in price tonight, and who to captain, then act (My team).

Content: deadline (from `/api/landing/` `deadline`), freshness, flagged players by ownership, price estimate (progress to change), Top 100 captains, the Experimental model captain card with its track record; then coming up, Top 100 team, fixture runs, value picks.

Constraints: seven-item nav (Home, Matches, Players, Stats Explorer, Teams, My team, Labs). Provenance labels on every figure. No provider names in copy. British English.

Unresolved: how the masthead and section index collapse inside the other six destinations' dense tools (planner pitch, Chart Lab, Stats Explorer table) is designed when each is rebuilt.

## Direction contract

THESIS: AeroFPL is the Saturday results paper, printed fresh each gameweek: the deadline is the front-page banner, late injury news is the Stop Press, and data is set in ruled tables. Refuses the equal-weight panel grid and the dark dashboard.

OWN-WORLD: salmon newsprint ground with black ink only; halftone dot screens replace colour for bars, fixture difficulty and photos; Sofia Sans Extra Condensed banners in caps, Sofia Sans and Sofia Sans Semi Condensed for text and tabular tables; double rules, column rules, hairlines; dashed boxes mean estimate, solid black tags mean official.

STORY: read the banner countdown and the one-line summary of your squad; scan the Stop Press; check the estimate box; compare Top 100 captains with the Experimental pick and its record; tap Check my team.

FIRST VIEWPORT: edition line and masthead; section index; full-width banner "58 minutes to the Gameweek 15 deadline" at display scale; standfirst left, live clock and Check my team right. Phone: banner first, a black deadline strip pins after it scrolls away.

FORM: Saturday results paper, candidate 1 of 7 (Impeccable's pick); seed key 1358bb2d.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
