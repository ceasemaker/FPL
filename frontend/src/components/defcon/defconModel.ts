// Defensive points (DEFCON): who earns FPL's 2-point defensive-contribution
// bonus most reliably. Shared by the classic /defcon page and The Pink's
// Defensive points view. Pure functions only, so `npm test` can run them.

export interface DefconRecent { gw: number; hits: number; matches: number; dc: number }
export interface DefconRow {
  id: number; name: string; team: string; teamShort: string; position: "DEF" | "MID" | "FWD"; threshold: number;
  price: number; ownership: number; matches: number; hits: number; hitRate: number; perMatch: number; per90: number | null;
  minutes: number; points: number; recent: DefconRecent[]; recentHits: number; recentMatches: number;
}
export interface DefconPayload { gameweek: number; thresholds: Record<string, number>; recentGameweeks: number; players: DefconRow[]; available: boolean }
export type DefconSort = "hitRate" | "perMatch" | "recent" | "points" | "value";
export type DefconPosition = "DEF" | "MID" | "FWD";

// One position, at least `minMatches` played, at or under `maxPrice` (£m, or
// any price when null), best first by the chosen measure.
export function defconRows(players: DefconRow[], pos: DefconPosition, minMatches: number, maxPrice: number | null, sort: DefconSort): DefconRow[] {
  return players
    .filter((p) => p.position === pos && p.matches >= minMatches && (maxPrice == null || p.price <= maxPrice * 10))
    .sort((a, b) => sort === "perMatch" ? b.perMatch - a.perMatch : sort === "recent" ? b.recentHits / (b.recentMatches || 1) - a.recentHits / (a.recentMatches || 1)
      : sort === "points" ? b.points - a.points : sort === "value" ? b.hitRate / b.price - a.hitRate / a.price : b.hitRate - a.hitRate || b.perMatch - a.perMatch);
}

// The bar a player must reach in a match: 10 actions for defenders, 12 otherwise.
export const defconThreshold = (data: DefconPayload | null, pos: DefconPosition) => data?.thresholds[pos] ?? (pos === "DEF" ? 10 : 12);

// "Hit rate per £m": hit rate (%) divided by price, so cheap reliable ones rank highest.
export const hitRatePerMillion = (p: Pick<DefconRow, "hitRate" | "price">) => (p.hitRate / (p.price / 10)) * 100;
