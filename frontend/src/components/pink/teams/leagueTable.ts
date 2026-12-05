// The Pink league table on /teams: the clubs from /api/teams/, their last
// five league results from the Matches calendar (/api/matches/calendar/) and
// their next five gameweeks from the fixture ticker (/api/fixtures/ticker/).
// Pure functions, so the joins and the sorting are tested
// (leagueTable.test.ts). Nothing here is invented: a column whose source is
// missing comes back as null and the page says so in words.

import type { ClubRow } from "../../../pages/teamPageModel";

// ---- Shapes of the two extra feeds (only the fields used here).

export interface TickerFixture { event: number; opponent: string | null; location: "H" | "A"; difficulty: number | null; fixture_id: number }
export interface TickerTeam { team_id: number; team_name: string; team_short_name: string; fixtures: TickerFixture[]; avg_difficulty: number | null }
export interface Ticker { start_gameweek: number; end_gameweek: number; teams: TickerTeam[] }

interface Side { id: string; name: string; short: string }
export interface CalendarMatch {
  matchId: string; kickoff: string; competitionId: number; home: Side; away: Side;
  status: "finished" | "upcoming" | "live"; score: [number, number] | null;
}
export interface Calendar { matches: CalendarMatch[] }

const PREMIER_LEAGUE = 8;

// ---- Form: the last few league results, oldest first.

export interface FormGame { res: "W" | "D" | "L"; matchId: string; home: boolean; opp: string; gf: number; ga: number }

export function leagueForm(cal: Calendar, clubId: string, n = 5): FormGame[] {
  const games = cal.matches
    .filter((m) => m.competitionId === PREMIER_LEAGUE && m.status === "finished" && m.score && (m.home.id === clubId || m.away.id === clubId))
    .sort((a, b) => a.kickoff.localeCompare(b.kickoff))
    .map((m) => {
      const home = m.home.id === clubId;
      const [hs, as] = m.score as [number, number];
      const gf = home ? hs : as, ga = home ? as : hs;
      return { res: gf > ga ? "W" : gf === ga ? "D" : "L", matchId: m.matchId, home, opp: home ? m.away.name : m.home.name, gf, ga } as FormGame;
    });
  return games.slice(-n);
}

export const formPoints = (form: FormGame[]) => form.reduce((s, g) => s + (g.res === "W" ? 3 : g.res === "D" ? 1 : 0), 0);

// ---- The next gameweeks: one slot per gameweek, with none (a blank) or
// several (a double) fixtures in it.

export interface GameweekSlot { gw: number; games: TickerFixture[] }

export function gameweekSlots(team: TickerTeam, start: number, end: number): GameweekSlot[] {
  const slots: GameweekSlot[] = [];
  for (let gw = start; gw <= end; gw++) slots.push({ gw, games: team.fixtures.filter((f) => f.event === gw) });
  return slots;
}

// ---- The rows.

export interface LeagueRow extends ClubRow {
  form: FormGame[] | null;         // null: the calendar didn't load
  formPts: number | null;
  next: GameweekSlot[] | null;     // null: no fixtures for this club (or the ticker didn't load)
  nextAvg: number | null;          // FPL difficulty averaged over the window
}

export function buildRows(clubs: ClubRow[], ticker: Ticker | null, cal: Calendar | null): LeagueRow[] {
  const byShort = new Map((ticker?.teams ?? []).map((t) => [t.team_short_name, t]));
  const byName = new Map((ticker?.teams ?? []).map((t) => [t.team_name, t]));
  return clubs.map((c) => {
    const form = cal ? leagueForm(cal, c.id) : null;
    const team = ticker ? byShort.get(c.short) ?? byName.get(c.name) : undefined;
    return {
      ...c,
      form,
      formPts: form && form.length ? formPoints(form) : null,
      next: team && ticker ? gameweekSlots(team, ticker.start_gameweek, ticker.end_gameweek) : null,
      nextAvg: team?.avg_difficulty ?? null,
    };
  });
}

// ---- Sorting. Every column has a natural first direction; missing values
// always sort last, and ties fall back to league position.

export type SortKey = "pos" | "name" | "p" | "w" | "d" | "l" | "gd" | "pts" | "form" | "next";
export type SortDir = "ascending" | "descending";

export const FIRST_DIR: Record<SortKey, SortDir> = {
  pos: "ascending", name: "ascending", p: "descending", w: "descending", d: "descending", l: "ascending",
  gd: "descending", pts: "descending", form: "descending", next: "ascending",
};

const value = (r: LeagueRow, k: SortKey): number | string | null | undefined =>
  k === "name" ? r.name : k === "form" ? r.formPts : k === "next" ? r.nextAvg : r[k];

export function sortRows(rows: LeagueRow[], key: SortKey, dir: SortDir): LeagueRow[] {
  const sign = dir === "ascending" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = value(a, key), vb = value(b, key);
    const ma = va == null, mb = vb == null;
    if (ma !== mb) return ma ? 1 : -1;
    if (!ma && !mb && va !== vb) {
      const c = typeof va === "string" ? va.localeCompare(vb as string) : (va as number) - (vb as number);
      if (c) return c * sign;
    }
    return (a.pos ?? 99) - (b.pos ?? 99);
  });
}

// The next click on a column head: flip it if it's already the sort,
// otherwise start it in its natural direction.
export function nextSort(current: { key: SortKey; dir: SortDir }, key: SortKey): { key: SortKey; dir: SortDir } {
  if (current.key !== key) return { key, dir: FIRST_DIR[key] };
  return { key, dir: current.dir === "ascending" ? "descending" : "ascending" };
}
