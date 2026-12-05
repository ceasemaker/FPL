# The Pink: foundation for the page PRs

The Pink (see `Design.md`, mocks in `.impeccable/mocks/the-pink/`) is built behind a preview switch:

- `?edition=pink` on any URL turns it on and remembers it in this browser; `?edition=classic` turns it off. The script that does this is in `frontend/index.html`, so it runs before the first paint.
- With it on, `<html data-edition="pink">` is set, the Sofia Sans fonts load, and `isPink` from `src/edition.ts` is `true`. Nothing changes without a page load.
- Every Pink rule is scoped to `[data-edition="pink"]`. With the switch off the site is exactly as before.

## Files

| File | What it holds |
|---|---|
| `pink-tokens.css` | Ink, paper, rule, halftone and font tokens (names match the mocks), the remap of the classic `--aero-*` tokens, and the page base (links, focus, selection, scrollbar, no shadows, square corners). |
| `pink-components.css` | The shared classes below. |
| `components/pink/Pink.tsx` | React versions of the pieces with structure: `SectionHead`, `ProvTag`, `EstimateBox`, `RankedBar`, `Missing`. |
| `components/pink/editionGameweek.ts` | The one rule for "which gameweek is this edition about": the gameweek being played while it is live, the next one once it has finished. The edition line uses it; the Home banner should too, so they never disagree. |
| `components/pink/PinkShell.tsx` | Edition line, masthead, seven-item section index, pinned deadline strip (phones). Replaces `<Navigation />` in preview. |
| `styles/tokens.ts` | Returns Pink values for SVG and canvas charts when the preview is on. |

## Tokens (CSS custom properties)

- Colours: `--pink`, `--pink-deep`, `--pink-pale`, `--ink`, `--ink-soft`, `--ink-muted` (placeholders only), `--rule`, `--hair`. Nothing else.
- Halftone screens (backgrounds, not colours): `--tone-20`, `--tone-40`, `--tone-60`, `--tone-80`, `--tone-solid`.
- Rules (border values): `--rule-hair`, `--rule-single`, `--rule-heading`, `--rule-estimate`, `--rule-double`.
- Faces: `--banner` (Extra Condensed), `--text` (Sofia Sans), `--table` (Semi Condensed). Sheet: `--gutter`, `--col-gap`, `--sheet-max`.

## Shared classes

| Class | Use |
|---|---|
| `.pink-sheet` | The printed page: 1360px max, 40px margins (16px on phones). |
| `.pink-head`, `.pink-head--small` | Section head over a 2px rule (or `<SectionHead small tag={…}>`). |
| `.pink-note` | The Faded Ink note that ends every block. |
| `.pink-rule` + `--hair` / `--heading` / `--double`, `.pink-band` | Rules as `<hr>`; `.pink-band` is the double rule between bands. |
| `.pink-tag` + `--official` / `--estimate` / `--scope` / `--stale` | Provenance tags (or `<ProvTag kind="…">`). Scope needs its own words, e.g. "PL only". |
| `.pink-estimate` | Dashed estimate box (or `<EstimateBox title="…">`). |
| `.pink-ranked`, `.pink-bar` + `--official` / `--estimate` | Halftone ranked bar with its number beside it. Use `<RankedBar value max display label>`; `label` is what a screen reader hears. |
| `.pink-tone-20` … `.pink-tone-solid` | Halftone fills for difficulty strips and keys. Always print the number too. |
| `.pink-table`, `.pink-scroll-x` | Ruled table; wrap wide tables in `.pink-scroll-x` and give the table a `min-width`. |
| `.pink-missing` | Missing data in words ("no xG"), never 0 (or `<Missing>`). |
| `.pink-btn` | The one primary square button per lead. Full width on phones. |
| `.pink-photo` | Wrap an `<img>` to print it as a halftone. |
| `.pink-dot` | The only round thing: a player on the pitch. |

## Notes for page PRs

- Type copy in sentence case; capitals come from the CSS.
- Mark a page's lead banner with `data-pink-lead` and the phone deadline strip will wait until it scrolls away (otherwise it waits for the section index).
- Write your page's Pink styles under `[data-edition="pink"]` until the final PR makes The Pink the default.
- `npm run audit:design` checks Pink stylesheets in `styles/pink/` and `components/pink/`: no colours outside the ink and paper tokens, no radius except 0 and 50%, no shadows. If you put Pink styles elsewhere, add the folder to `isPinkFile` in `scripts/design-audit.mjs`.
