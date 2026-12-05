// Fixture runs: every club's league fixtures, scored per gameweek. Shared by
// the classic Fixture planner (/fixtures) and The Pink's "Fixture runs" view
// inside Matches. Pure apart from the hook at the end.
import { useEffect, useState } from "react";

export interface Fixture {
  event: number; fixture_id?: number; opponent: string | null; location: "H" | "A"; difficulty: number | null;
  win_probability: number | null; odds_difficulty: number | null;
  clean_sheet: number | null; goals_for: number | null; goals_against: number | null;
}
export interface TeamRow {
  team_id: number; team_name: string; team_short_name: string; fixtures: Fixture[]; avg_difficulty: number | null;
  expected_market_wins: number | null; probability_win_all: number | null; probability_at_least_one: number | null; market_fixture_count: number;
  expected_clean_sheets: number | null; expected_goals_for: number | null; expected_goals_against: number | null;
}
interface Side { model: number; rule: number; gain: number; low: number; high: number }
export interface ModelRecord {
  matches: number; seasons: string[];
  cleanSheets: { vsLeagueAverage: Side; vsSeasonTable: Side }; goals: { vsLeagueAverage: Side; vsSeasonTable: Side };
  calibration: { band: string; predicted: number; actual: number; n: number }[];
}
export interface FixtureMatrix {
  current_gameweek: number; start_gameweek: number; end_gameweek: number; horizon: number;
  model: { available: boolean; record: ModelRecord | null };
  market: { available: boolean; snapshot_date: string | null; source: string | null; priced_fixture_count: number; total_fixture_count: number; type: string; includes_clean_sheet_odds: boolean; note: string };
  teams: TeamRow[];
}
export type Basis = "cs" | "goals" | "fdr" | "odds";
export type Position = "GKP" | "DEF" | "MID" | "FWD";
export type RunSort = "best" | "worst" | "az" | number;

export const BASES: [Basis, string][] = [["cs", "Clean sheet %"], ["goals", "Projected goals"], ["fdr", "FPL difficulty"], ["odds", "Win odds"]];
export const HORIZONS = [3, 4, 5, 6, 8, 10];

// One number per club-gameweek: higher is better for the club (doubles add, blanks are 0).
export function weekValue(fx: Fixture[], basis: Basis): number | null {
  if (!fx.length) return 0;
  if (basis === "cs") return fx.every((f) => f.clean_sheet == null) ? null : fx.reduce((s, f) => s + (f.clean_sheet ?? 0), 0);
  if (basis === "goals") return fx.every((f) => f.goals_for == null) ? null : fx.reduce((s, f) => s + (f.goals_for ?? 0), 0);
  if (basis === "odds") return fx.every((f) => f.win_probability == null) ? null : fx.reduce((s, f) => s + (f.win_probability ?? 0), 0);
  return fx.every((f) => f.difficulty == null) ? null : fx.reduce((s, f) => s + (6 - (f.difficulty ?? 3)), 0);
}

// Band 1 (best) .. 5 (worst) for one fixture; 0 when there is nothing to band.
export function band(f: Fixture, basis: Basis): number {
  if (basis === "fdr") return f.difficulty ?? 0;
  if (basis === "odds") return f.odds_difficulty ?? 0;
  if (basis === "cs") { const v = f.clean_sheet; return v == null ? 0 : v >= 0.45 ? 1 : v >= 0.35 ? 2 : v >= 0.27 ? 3 : v >= 0.2 ? 4 : 5; }
  const v = f.goals_for; return v == null ? 0 : v >= 2.0 ? 1 : v >= 1.6 ? 2 : v >= 1.3 ? 3 : v >= 1.0 ? 4 : 5;
}

export function cellText(f: Fixture, basis: Basis): string {
  if (basis === "cs") return f.clean_sheet == null ? "–" : `${Math.round(f.clean_sheet * 100)}%`;
  if (basis === "goals") return f.goals_for == null ? "–" : f.goals_for.toFixed(1);
  if (basis === "odds") return f.win_probability == null ? `FDR ${f.difficulty ?? "–"}` : `${Math.round(f.win_probability * 100)}% win`;
  return `FDR ${f.difficulty ?? "–"}`;
}

// The labels for bands 1..5 in each measure's key.
export function bandLabels(basis: Basis): string[] {
  return basis === "cs" ? ["45%+", "35–45%", "27–35%", "20–27%", "under 20%"] : basis === "goals" ? ["2.0+", "1.6–2.0", "1.3–1.6", "1.0–1.3", "under 1.0"] : ["1 easiest", "2", "3", "4", "5 hardest"];
}
export function measureName(basis: Basis): string {
  return basis === "cs" ? "Chance of a clean sheet" : basis === "goals" ? "Projected goals scored" : basis === "odds" ? "Win chance (bookmakers)" : "FPL difficulty";
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;

// Clean sheets and projected goals need the fixture model; without it, FDR.
export const effectiveBasis = (basis: Basis, modelOn: boolean): Basis => (!modelOn && (basis === "cs" || basis === "goals") ? "fdr" : basis);

export const gameweeksOf = (data: FixtureMatrix | null) => (data ? Array.from({ length: data.horizon }, (_, i) => data.start_gameweek + i) : []);

// The ticker's rows: best run first (or worst, A–Z, one gameweek, or the
// best rotation partners for one club, that club first). Hidden clubs drop out.
export function sortRows(data: FixtureMatrix, basis: Basis, sort: RunSort, hidden: Set<number>, partner: number | null): TeamRow[] {
  const gameweeks = gameweeksOf(data);
  const score = (t: TeamRow, gws: number[]) => gws.reduce((s, g) => s + (weekValue(t.fixtures.filter((f) => f.event === g), basis) ?? 0), 0);
  const visible = data.teams.filter((t) => !hidden.has(t.team_id));
  if (partner != null) {
    const anchor = data.teams.find((t) => t.team_id === partner);
    if (anchor) {
      const pairScore = (t: TeamRow) => gameweeks.reduce((s, g) => s + Math.max(
        weekValue(anchor.fixtures.filter((f) => f.event === g), basis) ?? 0,
        weekValue(t.fixtures.filter((f) => f.event === g), basis) ?? 0), 0);
      return [anchor, ...visible.filter((t) => t.team_id !== partner).sort((a, b) => pairScore(b) - pairScore(a))];
    }
  }
  if (sort === "az") return [...visible].sort((a, b) => a.team_name.localeCompare(b.team_name));
  if (typeof sort === "number") return [...visible].sort((a, b) => score(b, [sort]) - score(a, [sort]));
  const s = [...visible].sort((a, b) => score(b, gameweeks) - score(a, gameweeks));
  return sort === "worst" ? s.reverse() : s;
}

// The club's total over the window, or null when there is none.
export function teamTotal(t: TeamRow, basis: Basis): number | null {
  if (basis === "cs") return t.expected_clean_sheets;
  if (basis === "goals") return t.expected_goals_for;
  if (basis === "odds") return t.expected_market_wins;
  return t.avg_difficulty;
}
export const totalLabel = (basis: Basis) => (basis === "cs" ? "Clean sheets" : basis === "goals" ? "Goals" : basis === "odds" ? "Wins" : "Avg FDR");

// Each club's best and worst stretch of `length` gameweeks in the rest of the season.
export interface Run { from: number; to: number; score: number }
export function bestWorstRuns(data: FixtureMatrix, basis: Basis, length: number) {
  const gws = gameweeksOf(data);
  return data.teams.map((t) => {
    const per = gws.map((g) => weekValue(t.fixtures.filter((f) => f.event === g), basis) ?? 0);
    const windows: Run[] = gws.slice(0, Math.max(0, gws.length - length + 1)).map((g, i) => ({ from: g, to: g + length - 1, score: per.slice(i, i + length).reduce((a, b) => a + b, 0) }));
    const best = windows.reduce((a, b) => (b.score > a.score ? b : a), windows[0]);
    const worst = windows.reduce((a, b) => (b.score < a.score ? b : a), windows[0]);
    const next = windows[0];
    return { t, best, worst, next };
  }).filter((r) => r.best).sort((a, b) => b.best.score - a.best.score);
}
export const runUnit = (basis: Basis) => (basis === "cs" ? "clean sheets" : basis === "goals" ? "goals" : basis === "odds" ? "wins" : "ease points");
export const runFormat = (basis: Basis, v: number) => (basis === "fdr" ? v.toFixed(0) : v.toFixed(1));

// Pairs of clubs whose fixtures cover each other. Goalkeepers and defenders
// go by clean sheets, the rest by goals, unless FDR or odds are chosen.
export const rotationBasis = (basis: Basis, position: Position): Basis =>
  (basis === "fdr" || basis === "odds" ? basis : position === "GKP" || position === "DEF" ? "cs" : "goals");
export function rotationPairs(data: FixtureMatrix, basis: Basis, weeks: number, without: number | null) {
  const gws = Array.from({ length: Math.min(weeks, data.horizon) }, (_, i) => data.start_gameweek + i);
  const per = new Map(data.teams.map((t) => [t.team_id, gws.map((g) => weekValue(t.fixtures.filter((f) => f.event === g), basis) ?? 0)]));
  const pairs: { a: TeamRow; b: TeamRow; score: number; picks: string }[] = [];
  const pool = data.teams.filter((t) => t.team_id !== without);
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const a = pool[i], b = pool[j];
    const pa = per.get(a.team_id)!, pb = per.get(b.team_id)!;
    const picks = gws.map((_, k) => (pa[k] >= pb[k] ? a.team_short_name : b.team_short_name));
    pairs.push({ a, b, score: gws.reduce((s, _, k) => s + Math.max(pa[k], pb[k]), 0), picks: picks.join(" · ") });
  }
  pairs.sort((x, y) => y.score - x.score);
  return { pairs, gws };
}

// The two cheapest available players at a position for a club, as words.
export function cheapestFor(players: { name: string; team: string | null; position: string; status: string | null; price: number }[], team: string, position: Position): string {
  return players.filter((p) => p.team === team && p.position === position && p.status === "a")
    .sort((x, y) => x.price - y.price).slice(0, 2).map((p) => `${p.name} £${p.price.toFixed(1)}m`).join(", ");
}

// The ticker for `horizon` gameweeks from `start` (next gameweek when null),
// and, when `season` is on, the rest of the season for runs and rotation.
export function useFixtureMatrix(horizon: number, start: string | null, season: boolean) {
  const [data, setData] = useState<FixtureMatrix | null>(null);
  const [rest, setRest] = useState<FixtureMatrix | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    fetch(`/api/fixtures/ticker/?horizon=${horizon}${start ? `&start=${start}` : ""}`, { signal: controller.signal })
      .then(async (r) => { const body = await r.json(); if (!r.ok) throw new Error(body.error || "Fixtures could not be loaded."); return body as FixtureMatrix; })
      .then(setData)
      .catch((e) => { if (e.name !== "AbortError") setError(e.message); });
    return () => controller.abort();
  }, [horizon, start]);
  useEffect(() => {
    if (!season || rest) return;
    fetch("/api/fixtures/ticker/?horizon=38").then((r) => r.json()).then(setRest).catch(() => undefined);
  }, [season, rest]);
  return { data, season: rest, error };
}
