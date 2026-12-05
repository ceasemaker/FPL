// The Matches calendar's data and rules, shared by the classic page and The
// Pink (components/pink/matches). Pure apart from the two hooks at the end,
// so the rules can be tested under Node.
import { useEffect, useMemo, useState } from "react";
import { compById } from "./competitions.ts";

export interface Club { id: string; name: string; short: string }
export interface CalMatch {
  matchId: string; kickoff: string; competitionId: number; competition: string; round: string;
  home: Club; away: Club; status: "finished" | "live" | "upcoming"; score: [number, number] | null; penalties: [number, number] | null;
  gameweek: number | null; fixtureId: number | null; chances: [number, number, number] | null;
  live?: { period: string; clock: string } | null;
}
export interface Calendar { start: string; days: number; today: string; clubs: Club[]; matches: CalMatch[]; previous: Record<string, string> }
export type Group = "all" | "league" | "europe" | "cup";

export const DAYS = 21;  // three weeks fit a desktop screen without sideways scrolling
const DAY_MS = 86_400_000;
export const GROUPS: [Group, string][] = [["all", "Every competition"], ["league", "Premier League"], ["europe", "Europe"], ["cup", "Domestic cups"]];

export const dayKey = (d: Date) => d.toLocaleDateString("en-CA");                      // YYYY-MM-DD in the viewer's time zone
export const parseDay = (key: string) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (key: string, n: number) => dayKey(new Date(parseDay(key).getTime() + n * DAY_MS + 3_600_000));
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / DAY_MS);
export const mondayBefore = (key: string) => { const d = parseDay(key); return addDays(key, -((d.getDay() + 6) % 7)); };
const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
export const count = (n: number) => words[n] ?? String(n);
const POLL_MS = 60_000;

export interface Cell { match: CalMatch; home: boolean; opp: Club; rest: number | null; res: "W" | "D" | "L" | null; gf: number | null; ga: number | null }

export function cellFor(m: CalMatch, club: string, rest: number | null): Cell {
  const home = m.home.id === club;
  const [gf, ga] = m.score ? (home ? m.score : [m.score[1], m.score[0]]) : [null, null];
  let res: Cell["res"] = null;
  if (gf != null && ga != null && m.status === "finished") {
    res = gf > ga ? "W" : gf < ga ? "L" : "D";
    if (res === "D" && m.penalties) { const [pf, pa] = home ? m.penalties : [m.penalties[1], m.penalties[0]]; res = pf > pa ? "W" : "L"; }
  }
  return { match: m, home, opp: home ? m.away : m.home, rest, res, gf, ga };
}

// Each club's games by day, with the days since its previous game. Rest
// counts every competition, whatever a filter shows.
export function buildCells(data: Calendar): Record<string, Record<string, Cell>> {
  const out: Record<string, Record<string, Cell>> = {};
  for (const c of data.clubs) {
    out[c.id] = {};
    let prev = data.previous[c.id] ? dayKey(new Date(data.previous[c.id])) : null;
    for (const m of data.matches.filter((x) => x.home.id === c.id || x.away.id === c.id)) {
      const key = dayKey(new Date(m.kickoff));
      if (prev && prev >= key) { prev = key; continue; }
      out[c.id][key] = cellFor(m, c.id, prev ? daysBetween(prev, key) : null);
      prev = key;
    }
  }
  return out;
}

// The calendar for three weeks from `start`, refreshed every minute while a
// game is on (or has kicked off since the last load). A failed refresh keeps
// what's shown.
export function useCalendar(start: string): { data: Calendar | null; error: string | null } {
  const [data, setData] = useState<Calendar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    fetch(`/api/matches/calendar/?start=${addDays(start, -1)}&days=${DAYS + 2}`)
      .then((r) => { if (!r.ok) throw new Error(`The calendar couldn't be loaded (HTTP ${r.status}).`); return r.json() as Promise<Calendar>; })
      .then((d) => { if (alive) setData(d); })
      .catch((e: Error) => { if (alive && tick === 0) setError(e.message); });  // a failed refresh keeps what's shown
    return () => { alive = false; };
  }, [start, tick]);

  useEffect(() => {
    if (!data) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      if (data.matches.some((m) => m.status === "live" || (m.status === "upcoming" && Date.parse(m.kickoff) <= now && now - Date.parse(m.kickoff) < 3 * 3_600_000))) {
        setTick((t) => t + 1);
      }
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [data]);

  return { data, error };
}

export interface CalendarFilter { start: string; today: string; group: Group; club: string; sort: string | null; showPast: boolean; mark?: string }

// What the calendar shows for a filter: the days, the clubs in order, the
// list view's days, and whether any game falls in view.
export function useCalendarView(data: Calendar | null, f: CalendarFilter) {
  const { start, today, group, club, sort, showPast, mark } = f;
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => addDays(start, i)), [start]);
  const cells = useMemo(() => (data ? buildCells(data) : {}), [data]);
  const shown = (m: CalMatch) => group === "all" || compById(m.competitionId, m.competition).group === group;
  const inView = (m: CalMatch) => { const k = dayKey(new Date(m.kickoff)); return k >= start && k < addDays(start, DAYS); };

  const clubs = useMemo(() => {
    if (!data) return [];
    const busy = (id: string) => Object.values(cells[id] ?? {}).filter((c) => shown(c.match) && inView(c.match)).length;
    return [...data.clubs].sort((a, b) => (sort === "busy" ? busy(b.id) - busy(a.id) : 0) || a.name.localeCompare(b.name));
  }, [data, cells, group, sort, start]);

  const takeaway = useMemo(() => (data ? summarise(data, cells, today, mark) : null), [data, cells, today, mark]);

  const list = useMemo(() => {
    if (!data) return [];
    const rows = data.matches.filter((m) => inView(m) && shown(m) && (!club || m.home.id === club || m.away.id === club)
      && (showPast || dayKey(new Date(m.kickoff)) >= today || start > today));
    const byDay: [string, CalMatch[]][] = [];
    for (const m of rows) {
      const k = dayKey(new Date(m.kickoff));
      if (byDay.length && byDay[byDay.length - 1][0] === k) byDay[byDay.length - 1][1].push(m); else byDay.push([k, [m]]);
    }
    return byDay;
  }, [data, group, club, start, showPast, today]);

  const anyInView = !!data && data.matches.some((m) => inView(m) && shown(m));
  return { days, cells, clubs, list, takeaway, shown, anyInView };
}

// The two weeks ahead in one or two sentences: who plays most, and the
// shortest turnaround. Built only from the fixtures in view.
// `mark` names how the calendar marks a short turnaround.
export function summarise(data: Calendar, cells: Record<string, Record<string, Cell>>, today: string, mark = "marked with a dot"): string | null {
  const until = addDays(today, 14);
  const games = data.clubs.map((c) => {
    const upcoming = Object.entries(cells[c.id] ?? {}).filter(([k]) => k >= today && k < until).map(([, v]) => v);
    return { club: c, upcoming, comps: new Set(upcoming.map((u) => u.match.competitionId)).size };
  }).filter((g) => g.upcoming.length);
  if (!games.length) return null;
  const most = Math.max(...games.map((g) => g.upcoming.length));
  const least = Math.min(...games.map((g) => g.upcoming.length));
  const busiest = games.filter((g) => g.upcoming.length === most);
  const names = (gs: typeof games) => gs.length <= 3 ? gs.map((g) => g.club.name).join(gs.length === 2 ? " and " : ", ").replace(/, ([^,]*)$/, " and $1") : `${gs.length} clubs`;
  const comps = Math.max(...busiest.map((g) => g.comps));
  const times = (n: number) => n === 1 ? "once" : n === 2 ? "twice" : `${count(n)} times`;
  let text = `Next two weeks: ${names(busiest)} ${busiest.length === 1 ? "plays" : "play"} ${times(most)}${comps > 1 ? ` across ${count(comps)} competitions` : ""}`;
  if (least < most) text += `; ${names(games.filter((g) => g.upcoming.length === least))} ${times(least)}`;
  text += ".";
  const tight = games.flatMap((g) => g.upcoming.filter((u) => u.rest != null && u.rest <= 3).map((u) => ({ club: g.club, cell: u })))
    .sort((a, b) => (a.cell.rest ?? 9) - (b.cell.rest ?? 9));
  if (tight.length) {
    const t = tight[0];
    const day = new Date(t.cell.match.kickoff).toLocaleDateString([], { weekday: "long" });
    text += ` Tightest turnaround: ${t.club.name}, with ${count(t.cell.rest ?? 0)} days between games before ${day}'s ${compById(t.cell.match.competitionId, t.cell.match.competition).name} match.${tight.length > 1 ? ` ${tight.length} games in all come three days or less after the club's previous one (${mark}).` : ""}`;
  }
  return text;
}
