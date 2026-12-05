// The watchlist's rules, shared by the classic /watchlist page and The Pink's
// Watching view. Pure functions only (no React), so `npm test` can run them
// under Node. The data comes from useWatchlistData (/api/watchlist/).

export interface WatchCell { opp: string; home: boolean; difficulty: number | null; cleanSheet: number | null; goals: number | null }
export interface WatchPlayer {
  id: number; name: string; team: string; teamShort: string; position: string; price: number; form: number; points: number;
  ownership: number; status: string; news: string; chance: number | null;
  projected: Record<string, number | null>; fixtures: Record<string, WatchCell[]>;
  rotation: { starts: number; clubGames: number; next14: number } | null;
}
export interface WatchPayload { gameweeks: number[]; players: WatchPlayer[]; fixtureModel: boolean }
export type WatchSort = "added" | "projected" | "price" | "form" | "move";

export const money = (t: number) => `£${(t / 10).toFixed(1)}m`;

// One band per fixture, 1 (best) to 5 (worst): clean-sheet chance for keepers
// and defenders, projected goals for midfielders and forwards, FPL difficulty
// without the model.
export function band(c: WatchCell, pos: string): number {
  if ((pos === "GKP" || pos === "DEF") && c.cleanSheet != null) { const v = c.cleanSheet; return v >= 0.45 ? 1 : v >= 0.35 ? 2 : v >= 0.27 ? 3 : v >= 0.2 ? 4 : 5; }
  if ((pos === "MID" || pos === "FWD") && c.goals != null) { const v = c.goals; return v >= 2 ? 1 : v >= 1.6 ? 2 : v >= 1.3 ? 3 : v >= 1 ? 4 : 5; }
  return c.difficulty ?? 0;
}

export const cellNote = (c: WatchCell, pos: string) => ((pos === "GKP" || pos === "DEF") && c.cleanSheet != null ? `${Math.round(c.cleanSheet * 100)}%`
  : (pos === "MID" || pos === "FWD") && c.goals != null ? c.goals.toFixed(1) : `FDR ${c.difficulty ?? "–"}`);

// Projected points over the next three gameweeks (a gameweek without a figure adds 0).
export const next3 = (p: WatchPlayer, gameweeks: number[]) => gameweeks.slice(0, 3).reduce((s, g) => s + (p.projected[String(g)] ?? 0), 0);

// The players still on the list, in one position or all, in the chosen order.
// `move` is FPL's progress towards a price change, or null where it has none.
export function watchRows(
  data: WatchPayload | null,
  ids: number[],
  pos: string,
  sort: WatchSort,
  move: (id: number) => number | null,
): WatchPlayer[] {
  const gws = data?.gameweeks ?? [];
  const list = (data?.players ?? []).filter((p) => ids.includes(p.id) && (pos === "all" || p.position === pos));
  const mv = (p: WatchPlayer) => move(p.id) ?? -999;
  if (sort === "projected") return [...list].sort((a, b) => next3(b, gws) - next3(a, gws));
  if (sort === "price") return [...list].sort((a, b) => b.price - a.price);
  if (sort === "form") return [...list].sort((a, b) => b.form - a.form);
  if (sort === "move") return [...list].sort((a, b) => mv(b) - mv(a));
  return [...list].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

// "Add a player": up to eight not yet on the list whose name or club matches
// what's typed (two letters or more).
export function addCandidates<T extends { id: number; name: string; team: string | null }>(players: T[], ids: number[], q: string): T[] {
  if (q.trim().length < 2) return [];
  return players.filter((p) => !ids.includes(p.id) && `${p.name} ${p.team}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
}
