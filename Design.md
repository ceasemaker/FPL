---
name: AeroFPL
description: The Saturday results paper for Fantasy Premier League managers, printed fresh each gameweek. Black ink on salmon newsprint.
colors:
  pink: "#f2d3c7"
  pink-deep: "#e9c0b1"
  pink-pale: "#f7e2d9"
  ink: "#1a1414"
  ink-soft: "#4a3530"
  ink-muted: "#6b4f48"
  rule: "#1a1414"
  hair: "rgba(26, 20, 20, 0.28)"
typography:
  masthead:
    fontFamily: "\"Sofia Sans Extra Condensed\", \"Arial Narrow\", sans-serif"
    fontSize: "clamp(64px, 11vw, 148px)"
    fontWeight: 900
    lineHeight: 0.86
    letterSpacing: "-0.01em"
  banner:
    fontFamily: "\"Sofia Sans Extra Condensed\", \"Arial Narrow\", sans-serif"
    fontSize: "clamp(54px, 9.4vw, 136px)"
    fontWeight: 900
    lineHeight: 0.84
    letterSpacing: "-0.005em"
  feature-name:
    fontFamily: "\"Sofia Sans Extra Condensed\", \"Arial Narrow\", sans-serif"
    fontSize: "clamp(76px, 13vw, 188px)"
    fontWeight: 900
    lineHeight: 0.82
    letterSpacing: "-0.01em"
  section-head:
    fontFamily: "\"Sofia Sans Extra Condensed\", \"Arial Narrow\", sans-serif"
    fontSize: "34px"
    fontWeight: 900
    lineHeight: 0.95
    letterSpacing: "0.005em"
  section-head-small:
    fontFamily: "\"Sofia Sans Extra Condensed\", \"Arial Narrow\", sans-serif"
    fontSize: "27px"
    fontWeight: 900
    lineHeight: 0.95
    letterSpacing: "0.005em"
  figure-large:
    fontFamily: "\"Sofia Sans Extra Condensed\", \"Arial Narrow\", sans-serif"
    fontSize: "38px"
    fontWeight: 900
    lineHeight: 1
  figure:
    fontFamily: "\"Sofia Sans Extra Condensed\", \"Arial Narrow\", sans-serif"
    fontSize: "20px"
    fontWeight: 800
    lineHeight: 1
  standfirst:
    fontFamily: "\"Sofia Sans\", system-ui, sans-serif"
    fontSize: "clamp(19px, 1.7vw, 23px)"
    fontWeight: 500
    lineHeight: 1.35
  body:
    fontFamily: "\"Sofia Sans\", system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "\"tnum\""
  name:
    fontFamily: "\"Sofia Sans\", system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    lineHeight: 1.2
  table:
    fontFamily: "\"Sofia Sans Semi Condensed\", \"Sofia Sans\", system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1.3
    fontFeature: "\"tnum\""
  table-head:
    fontFamily: "\"Sofia Sans Semi Condensed\", \"Sofia Sans\", system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "0.07em"
  index:
    fontFamily: "\"Sofia Sans Semi Condensed\", \"Sofia Sans\", system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.06em"
  meta:
    fontFamily: "\"Sofia Sans Semi Condensed\", \"Sofia Sans\", system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.4
  tag:
    fontFamily: "\"Sofia Sans Semi Condensed\", \"Sofia Sans\", system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.1em"
  button:
    fontFamily: "\"Sofia Sans Semi Condensed\", \"Sofia Sans\", system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.06em"
rounded:
  none: "0px"
  dot: "50%"
spacing:
  gutter: "40px"
  gutter-phone: "16px"
  column-gap: "36px"
  band-gap: "34px"
  row: "10px"
  sheet-max: "1360px"
  touch-min: "44px"
  button-height: "48px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.pink}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0 26px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.pink}"
    textColor: "{colors.ink}"
  tag-official:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.pink}"
    typography: "{typography.tag}"
    rounded: "{rounded.none}"
    padding: "4px 6px 3px"
  tag-estimate:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.tag}"
    rounded: "{rounded.none}"
    padding: "4px 6px 3px"
  tag-scope:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.tag}"
    rounded: "{rounded.none}"
    padding: "4px 6px 3px"
  index-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.index}"
    padding: "13px 18px 11px"
    height: "44px"
  index-item-active:
    backgroundColor: "{colors.pink-deep}"
    textColor: "{colors.ink}"
  deadline-strip:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.pink}"
    padding: "8px 16px"
  search-field:
    backgroundColor: "{colors.pink-pale}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  ranked-bar-track:
    backgroundColor: "{colors.pink-deep}"
    rounded: "{rounded.none}"
    height: "12px"
  pitch:
    backgroundColor: "{colors.pink-pale}"
    rounded: "{rounded.none}"
    padding: "18px 10px"
---

# Design System: AeroFPL

> **Status (5 December 2026).** This file describes the new world, "The Pink". The reference is the set of built mocks in `.impeccable/mocks/the-pink/` (`style.css`, `home.html`, `player.html`, `pink.js`). The live app has **not** been restyled yet: it still runs the old graphite and lime look from `frontend/src/styles/design-system.css`. When you rebuild a screen, follow this file and the mocks, not the old stylesheet. This file replaces the earlier graphite and lime design system entirely.

## Overview

**Creative North Star: "The Saturday Results Paper"**

AeroFPL is a football results paper, printed fresh each gameweek. The deadline is the front-page banner, late injury news is the Stop Press, and the numbers are set in ruled tables. It is black ink on salmon newsprint and nothing else: no second colour, no cards, no shadows. Anything that would normally be colour (bar fills, fixture difficulty, photos) is drawn with halftone dot screens instead, the way a newspaper prints greys.

The page is read top to bottom like a front page. One story leads at huge size, the rest step down in clear sizes, and columns are separated by thin vertical rules. Density is high, as in a sports results page, but every block has a heading, a source tag and a plain-English note underneath saying what the numbers are and where their limits are.

Honesty is drawn, not only written. Whether a number is official, our estimate, or out of date is shown by the shape of its line (solid, dashed, struck through), so it still reads in greyscale, on a cheap phone screen, or for someone who cannot tell colours apart. The page refuses the dark dashboard and the equal-weight grid of panels.

**Key Characteristics:**
- Salmon newsprint ground, black ink only.
- Halftone dot screens instead of colour.
- Extra-condensed capital banners; condensed text and table faces with tabular figures.
- Double rules between bands, single rules between columns, faint hairlines between rows.
- Provenance shown by line form: solid black tag = official, dashed = estimate, struck = out of date.
- Square corners everywhere; the only circles are players on the pitch diagram.

## Colors

One ink on one paper, with two slightly different paper tints for "pressed" and "inset" areas.

### Primary
- **Press Black** (ink): all text, every rule, the button, the official tag, the pinned deadline strip and every halftone dot. It is the only ink.

### Neutral
- **Salmon Newsprint** (pink): the page ground everywhere. Also the text colour when something is reversed out of black (button, official tag, deadline strip, text selection).
- **Pressed Pink** (pink-deep): a slightly darker tint for the hovered and current section in the index, the empty track of ranked bars, and the scrollbar track.
- **Pale Newsprint** (pink-pale): inset areas that need to sit a touch forward: the search field, the pitch diagram, and the label patches behind player names on the pitch.
- **Faded Ink** (ink-soft): secondary text: freshness line, notes under blocks, club and price after a player's name, small labels.
- **Pencil** (ink-muted): placeholder text in the search field only.
- **Column Rule** (rule): the same black as the ink, named separately for heavy rules (double rules, column rules, heading underlines).
- **Hairline** (hair): the faint line between list rows and table rows.

### Halftone screens (the "greys")
Halftone screens are dot patterns of the ink on a 4px grid; the bigger the dot, the darker the tone. They are not flat colours, so they live in the sidecar (`.impeccable/design.json`, `extensions.halftone`) and in the mocks as CSS variables:
- **Tone 20**: dot fills 22% of its cell. Easiest fixtures (difficulty 2).
- **Tone 40**: 34%. Estimate bars, difficulty 3, the fill of player dots on the pitch.
- **Tone 60**: 46%. Default ranked bars.
- **Tone 80**: 58%. Official or standout bars (Top 100 captains, top-tenth percentile), difficulty 4.
- **Solid ink**: difficulty 5.

Photos get the same treatment: greyscale, high contrast, multiplied onto the pink, with a 3px pink dot screen laid over them.

### Named Rules
**The One Ink Rule.** Black on pink, nothing else. No accent colour, no red for injuries, no green for rises. If something needs to stand out, make it bigger, bolder, reversed out of black, or give it a heavier rule.

**The Screen Not Colour Rule.** Any scale (difficulty, percentile, progress) is drawn with halftone tone steps, and the actual number is always printed next to it.

## Typography

**Display Font:** Sofia Sans Extra Condensed (with Arial Narrow, sans-serif), weights 700 to 900.
**Body Font:** Sofia Sans (with system-ui), weights 400 to 800.
**Table and label Font:** Sofia Sans Semi Condensed (with Sofia Sans, system-ui), weights 500 to 800.
All three are loaded from Google Fonts. Figures are tabular everywhere (set on the page body), so columns of numbers line up.

**Character:** a tall, tight, shouting banner face over a calm, sturdy text face from the same family. The semi-condensed cut does the newspaper "agate" work: tables, tags, the section index and small print.

### Hierarchy
- **Masthead** (900, 64px to 148px; 56px on phones, left-aligned): the word "AeroFPL" only, centred under the edition line.
- **Banner** (900, 54px to 136px; 64px on phones, capitals): the one lead story per page, on Home the deadline countdown.
- **Feature name** (900, 76px to 188px; 76px on phones, capitals): the player's name on a player page.
- **Section head** (900, 34px, or 27px for quieter blocks; 30px on phones, capitals): every block heading, underlined with a 2px rule.
- **Figures** (Extra Condensed 800 to 900, 20px to 40px): headline numbers such as the clock (40px), fact figures (38px), chance of playing (26px), ranked values (20px).
- **Standfirst** (Sofia Sans 500, 19px to 23px, max about 46 characters wide; 18px on phones): the one-paragraph summary under a banner.
- **Body** (400, 16px, line height 1.5): news lines, notes in boxes, record lines.
- **Names** (Sofia Sans 800, 17px; 19px in the Stop Press): player names in lists.
- **Table** (Semi Condensed 500, 15px): table cells; column heads 800, 12px, capitals, spaced 0.07em.
- **Meta** (Semi Condensed 500 to 600, 13px): edition line, notes under blocks, breadcrumbs, colophon.
- **Tag** (Semi Condensed 700, 11px, capitals, spaced 0.1em): provenance tags and the "In your team" mark.

### Named Rules
**The Headline Ramp Rule.** Size is the ranking. One banner per page; everything else steps down to section heads. Never put two banner-size lines on one screen.

**The Written Sentence Case Rule.** Copy is written in sentence case. Capitals in banners, section heads, the index, tags and buttons come from styling, not from typing in capitals, so the words stay correct if the style changes.

## Layout

A single printed sheet, at most 1360px wide, centred, with 40px side margins (16px on phones) and 64px at the foot.

Top to bottom on every page: edition line, masthead, section index, then the lead (banner or feature), then bands of columns. Columns are split by a 1px vertical rule with 36px either side. Home uses a three-column band in a 5:3:4 ratio for the deadline answers, then quieter two-column bands in 7:5. Each band is separated by a 4px double rule with 34px of space above it.

Lists are ruled rather than spaced: each row is about 9px to 13px top and bottom with a hairline under it. Every block ends with a short note in Faded Ink.

**Tablet (up to 1080px):** the three-column band becomes two columns; the captain block drops below, full width, under a double rule. Index items tighten to 12px side padding.

**Phone (up to 760px):**
- Everything stacks into one column; the vertical column rules become double rules between stacked blocks.
- The masthead shrinks to 56px and sits left; the search field is hidden.
- The section index becomes one horizontally scrolling row that bleeds to the screen edges, with no visible scrollbar.
- The banner is the first thing on screen. Once it scrolls away, a black deadline strip pins to the top.
- The "Check my team" button stretches to full width.
- Wide tables (fixture runs, last five games) scroll sideways inside their block, with a minimum width (480px and 520px), rather than squashing.
- Ownership in the Stop Press moves under the name as a line of text.

### Named Rules
**The Phone Is A Full Edition Rule.** Phone layouts are designed, not shrunk: same content, same order, stacked, with tables that scroll sideways and touch targets of at least 44px.

## Elevation & Depth

Flat. There are no shadows anywhere. Depth comes from ink weight and paper tint: reversed-out black for the most important marks, Pressed Pink for the current or hovered item, Pale Newsprint for inset areas, and rules of different weights (hairline, 1px, 2px, 4px double) to group things.

### Named Rules
**The Newsprint Is Flat Rule.** No drop shadows, no blur, no glow, no raised cards. If a thing needs separating, rule it off.

## Shapes

Square corners throughout (0px). Boxes are drawn with rules, not filled panels: a 2px solid black box for official or important blocks (captain model card, next fixtures strip, pitch, feature photo), a 2px dashed box for estimates. The only round shapes are the player dots on the pitch diagram (50%). Rule weights carry meaning:
- **Hairline** (1px, faint): between rows.
- **Single rule** (1px black): under the edition line, between columns, under the lead.
- **Heading rule** (2px black): under every section head and table header.
- **Double rule** (4px double): above the section index, between bands, above the colophon.

## Components

### Masthead and edition line
The top of every page. A thin edition line reads like a newspaper's dateline and doubles as the data freshness notice: "Gameweek 15 edition", the date, then "Data through GW14 · updated" with the time of the last refresh in Faded Ink. A search field (Pale Newsprint, 1px black border, square) sits at the right on desktop. Below it, "AeroFPL" is set at masthead size and links Home.

### Section index (the seven-item nav)
A row of seven links between a double rule above and a single rule below: **Home, Matches, Players, Stats Explorer, Teams, My team, Labs**, in that order. Semi Condensed 700, 15px, capitals. Items are split by hairlines, at least 44px tall. Hover and the current page both get Pressed Pink; the current page also gets a 3px black underline and is marked `aria-current="page"`. On phones it scrolls sideways.

### Banner headline and countdown
The lead on Home is the deadline itself as a sentence: "58 minutes to the Gameweek 15 deadline", at banner size, counting down live. Under it, the standfirst on the left summarises your squad in one sentence; on the right, a live clock (40px figures) with the local time and day underneath, and the "Check my team" button. The clock is not announced to screen readers every second.

### Pinned deadline strip (phone)
A black bar with pink text that slides down from the top once the banner has scrolled away: "GW15 deadline 58:00" and a "Check my team" link. It slides in over 0.35s and appears instantly when the person prefers reduced motion. It only shows on phones (on desktop mock pages without a banner, such as the player page, it is shown straight away). It repeats the banner, so it is hidden from screen readers and its link is out of the tab order.

### Stop Press list
Flagged players in popular squads, ordered by ownership. Each row: a square chance-of-playing box (2px black border, the percentage in 26px figures, the status word underneath; reversed to solid black when the chance is 0%), the name with club, position and price, the news line, and ownership on the right. Your own players carry a small reversed "In your team" mark. The block heading carries the "Official FPL" tag.

### Estimate box
Anything we estimate sits inside a 2px dashed box with a dashed heading rule and an "Estimate" tag, so the shape itself says "this is ours, not official". Used for likely price rises (with a dashed line above the "Likely to fall" sentence) and the price estimate on a player page.

### Provenance tags
Small square labels in tag type, placed after a heading or figure:
- **Official**: solid black, pink text ("Official FPL").
- **Estimate**: outlined with a dashed border ("Estimate", "Experimental").
- **Scope**: outlined with a solid 1px border, for limits on coverage ("PL only").
- **Out of date**: outlined, with the label struck through. Defined in the stylesheet but not yet shown in a mock; its exact wording and placement are still to be designed.

The words always say the state; the line form backs it up. Never rely on the border style alone.

### Halftone ranked bars
A 12px Pressed Pink track with a halftone fill and a 2px black end-cap line. Bar length is the only encoding. Official counts use Tone 80, estimates use Tone 40 with a dashed end cap, others Tone 60. Every bar has its number printed beside it and a text label for screen readers (for example "N% of the way to a rise").

### Ruled tables
Full width, collapsed borders, Semi Condensed 15px with tabular figures. Column heads are capitals with a 2px rule underneath; rows are split by hairlines. The first column is left-aligned, numbers right-aligned. Row heads (team, gameweek) are bold. Missing data is written as words in Faded Ink ("no xG"), never shown as zero. Fixture difficulty cells print the opponent, a small halftone strip and the difficulty number. A key line explains the tones; capitals mean home games, lower case away.

### Pitch diagram
A 2px black box on Pale Newsprint with a halfway line and two penalty boxes drawn in 1px rules. Players are 30px circles (24px on phones) with a Tone 40 fill and 2px black ring; the captain gets a small reversed "C". Name and club with ownership sit underneath on Pale Newsprint patches so the lines never cut through text.

### Captain model card
A 2px solid black box headed "Our model's pick" with an "Experimental" estimate tag, the pick at 46px in capitals, projected points, a halftone photo, and the record line comparing it with captaining the most-owned player. The record line must always be shown with the pick.

### Buttons
- **Shape:** square (0px), at least 48px tall, 26px side padding.
- **Primary:** solid black with pink capitals, Semi Condensed 800, 17px, 2px black border.
- **Hover:** reverses to pink with black text, over 0.1s.
- **Phone:** stretches to fill the row.
There is one primary action per lead ("Check my team").

### Links, focus and selection
- **Links:** inherit the ink, 1px underline set 3px below the text; the underline thickens to 2px on hover.
- **Focus:** a 3px solid black outline, 3px clear of the element, on every focusable thing.
- **Selection:** black highlight with pink text.
- **Scrollbar:** black thumb on a Pressed Pink track.

## Accessibility

Target WCAG 2.2 AA. Measured contrast of the palette:
- Press Black on Salmon Newsprint 12.9:1, on Pressed Pink 11.0:1, on Pale Newsprint 14.6:1.
- Faded Ink on Salmon Newsprint 8.1:1, on Pressed Pink 6.9:1.
- Pencil on Pale Newsprint 5.9:1 and on Salmon Newsprint 5.3:1, but only 4.5:1 on Pressed Pink, which is just short of AA for small text. Keep Pencil off Pressed Pink.

Colour is never the only carrier of meaning: difficulty prints its number, bars print their value and carry a text label, provenance tags spell out their state, and missing data is written in words. Touch targets are at least 44px. Motion is limited to the deadline strip, and it switches off for reduced motion.

## Voice

- British English spelling and dates ("5 December", "favourite", "analyse").
- Sentence case in the written copy; styling adds capitals where the design calls for them.
- Plain, direct, evidence-first: say what the number is, where it comes from and its limits in the note under each block.
- Never name data providers in visible copy. Say "Official FPL", "match stats", "Premier League only".
- No invented claims: no testimonials, user numbers, accuracy figures or "predictions" from models that have not beaten a simple rule. The captain model stays labelled Experimental beside its record.

## Do's and Don'ts

### Do:
- **Do** use only Press Black ink on the pink papers (pink, pink-deep, pink-pale).
- **Do** draw scales with halftone tone steps (20, 40, 60, 80, solid) and print the number beside them.
- **Do** put every estimate inside a dashed box or behind a dashed tag, and every official figure behind a solid black "Official FPL" tag.
- **Do** separate bands with a 4px double rule, columns with a 1px rule and rows with hairlines.
- **Do** keep corners square and surfaces flat.
- **Do** write a short note under each block saying what the numbers are and their limits.
- **Do** design the phone layout as carefully as desktop: stacked columns, sideways-scrolling tables, 44px targets, the pinned deadline strip.

### Don't:
- **Don't** add a second colour, including red, amber or green for status or difficulty.
- **Don't** use shadows, rounded cards or filled panels.
- **Don't** put two banner-size headlines on one screen.
- **Don't** show missing data as zero or fill gaps with a plausible guess; write "no xG" or similar.
- **Don't** rely on border style alone for provenance; the tag must also say it in words.
- **Don't** type copy in capitals; let the styling do it.
- **Don't** name data providers in visible copy.
