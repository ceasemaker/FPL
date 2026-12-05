// The Players list's rules, shared by the classic page (pages/PlayersPage.tsx,
// components/PlayersTable.tsx) and The Pink's Players views. Pure functions
// only (no React), so `npm test` can run them under Node.

import type { Player } from "../../hooks/usePlayers";

export function positionLabel(elementType: number, missing = "—"): string {
  switch (elementType) {
    case 1: return "GKP";
    case 2: return "DEF";
    case 3: return "MID";
    case 4: return "FWD";
    default: return missing;
  }
}

// Points per 90 over the last three gameweeks, per £1m. 0 when he hasn't played.
export function calculateBestValue(player: Pick<Player, "now_cost" | "points_last_3" | "minutes_last_3">): number {
  if (player.now_cost === 0 || player.minutes_last_3 === 0) return 0;
  const pointsPer90 = (player.points_last_3 / player.minutes_last_3) * 90;
  const costInMillions = player.now_cost / 10;
  return pointsPer90 / costInMillions;
}

// Accents and case don't matter: "gross" finds Groß, "odegaard" finds Ødegaard.
export function fold(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/ø/gi, "o").toLowerCase();
}

export function matchesSearch(player: Pick<Player, "web_name" | "first_name" | "second_name" | "team">, query: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  return [player.web_name, `${player.first_name} ${player.second_name}`, player.team ?? ""].some((s) => fold(s).includes(q));
}

export interface PlayerFilters {
  team?: string;            // "all" or a club's short name
  position?: string;        // "all" or "1".."4" (FPL element_type)
  maxFdr?: number | null;   // average FPL difficulty of the next three fixtures
  minPrice?: number | null; // £m
  maxPrice?: number | null; // £m
  minBestValue?: number;
  search?: string;          // matched on the client (the classic page asks the server instead)
}

// `availability` decides the status filter (components/availability.ts), passed
// in so this file stays free of the CSS import that module carries.
export function filterPlayers(
  players: Player[],
  filters: PlayerFilters,
  availability: (player: Player) => boolean = () => true,
): Player[] {
  const { team = "all", position = "all", maxFdr = null, minPrice = null, maxPrice = null, minBestValue = 0, search = "" } = filters;
  return players.filter((player) => {
    if (team !== "all" && player.team !== team) return false;
    if (position !== "all" && player.element_type !== Number(position)) return false;
    // Players without fixtures stay in: no fixtures isn't a hard run.
    if (maxFdr != null && player.avg_fdr !== null && player.avg_fdr > maxFdr) return false;
    if (minPrice != null && player.now_cost < Math.round(minPrice * 10)) return false;
    if (maxPrice != null && player.now_cost > Math.round(maxPrice * 10)) return false;
    if (!availability(player)) return false;
    if (minBestValue > 0 && calculateBestValue(player) < minBestValue) return false;
    if (search && !matchesSearch(player, search)) return false;
    return true;
  });
}

// Injury view: the ones that hit the most managers first.
export function byOwnership(players: Player[]): Player[] {
  return [...players].sort((a, b) => (b.selected_by_percent ?? 0) - (a.selected_by_percent ?? 0));
}

export type SortField =
  | "web_name"
  | "team"
  | "element_type"
  | "now_cost"
  | "total_points"
  | "form"
  | "avg_fdr"
  | "expected_goals"
  | "goals_scored"
  | "assists"
  | "expected_assists"
  | "clean_sheets"
  | "expected_clean_sheets"
  | "selected_by_percent"
  | "best_value"
  | "price_change";

export interface SortConfig {
  field: SortField;
  direction: "asc" | "desc";
}

// Clicking a column head: a new column starts high to low (or `first`); the
// same column flips.
export function nextSort(prev: SortConfig, field: SortField, first: "asc" | "desc" = "desc"): SortConfig {
  if (prev.field !== field) return { field, direction: first };
  return { field, direction: prev.direction === "desc" ? "asc" : "desc" };
}

export function sortValue(player: Player, field: SortField, priceProgress: (id: number) => number): number | string {
  switch (field) {
    case "web_name": return player.web_name;
    case "team": return player.team || "";
    case "element_type": return player.element_type;
    case "now_cost": return player.now_cost;
    case "total_points": return player.total_points;
    case "form": return player.form || 0;
    case "avg_fdr": return player.avg_fdr || 0;
    case "expected_goals": return player.expected_goals || 0;
    case "goals_scored": return player.goals_scored;
    case "assists": return player.assists;
    case "expected_assists": return player.expected_assists || 0;
    case "clean_sheets": return player.clean_sheets;
    case "expected_clean_sheets": return player.expected_clean_sheets;
    case "selected_by_percent": return player.selected_by_percent || 0;
    case "best_value": return calculateBestValue(player);
    case "price_change": return priceProgress(player.id);
  }
}

export function sortPlayers(players: Player[], sort: SortConfig, priceProgress: (id: number) => number = () => 0): Player[] {
  const { field, direction } = sort;
  return [...players].sort((a, b) => {
    const valA = sortValue(a, field, priceProgress);
    const valB = sortValue(b, field, priceProgress);
    if (valA < valB) return direction === "asc" ? -1 : 1;
    if (valA > valB) return direction === "asc" ? 1 : -1;
    return 0;
  });
}
