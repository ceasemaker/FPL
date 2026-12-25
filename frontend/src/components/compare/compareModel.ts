// Pure logic for the Compare page, tested with `node --test`.

export const MAX_COMPARE_PLAYERS = 4;

/** Player ids from `?ids=1,2,3`: whole positive numbers only, no repeats, at most four. */
export function parseCompareIds(raw: string | null): number[] {
  if (!raw) return [];
  const ids: number[] = [];
  for (const part of raw.split(",")) {
    const id = Number(part.trim());
    if (Number.isInteger(id) && id > 0 && !ids.includes(id)) ids.push(id);
  }
  return ids.slice(0, MAX_COMPARE_PLAYERS);
}

export interface GameweekRow {
  game_week: number;
  fixtures?: { opponent: string; was_home: boolean }[];
  total_points?: number | null;
  minutes?: number | null;
  goals_scored?: number | null;
  assists?: number | null;
  bonus?: number | null;
}

export interface FormRow {
  event: number;
  /** "ARS (A)", or "ARS (A), CHE (H)" in a double gameweek. */
  opponents: string;
  total_points: number;
  minutes: number;
  goals_scored: number;
  assists: number;
  bonus: number;
}

/**
 * The latest gameweeks first, from `/api/players/<id>/gameweeks/`. A row with
 * no fixture, no minutes and no points is a gameweek his club has not played
 * yet (or a blank one), so it is left out rather than shown as a zero.
 */
export function recentForm(gameweeks: GameweekRow[] | null | undefined, count = 5): FormRow[] {
  if (!Array.isArray(gameweeks)) return [];
  return gameweeks
    .filter((gw) => (gw.fixtures ?? []).length > 0 || (gw.minutes ?? 0) > 0 || (gw.total_points ?? 0) !== 0)
    .sort((a, b) => b.game_week - a.game_week)
    .slice(0, count)
    .map((gw) => ({
      event: gw.game_week,
      opponents: (gw.fixtures ?? []).map((f) => `${f.opponent} (${f.was_home ? "H" : "A"})`).join(", ") || "Opponent not available",
      total_points: gw.total_points ?? 0,
      minutes: gw.minutes ?? 0,
      goals_scored: gw.goals_scored ?? 0,
      assists: gw.assists ?? 0,
      bonus: gw.bonus ?? 0,
    }));
}

/** True when the attributes feed has something to draw for at least one player. */
export function hasRadarData(payload: unknown): boolean {
  const players = (payload as { players?: unknown } | null)?.players;
  if (!Array.isArray(players)) return false;
  return players.some((p) => {
    const attributes = (p as { attributes?: Record<string, unknown> } | null)?.attributes;
    return !!attributes && typeof attributes === "object" && Object.values(attributes).some((v) => typeof v === "number");
  });
}

/** Thrown by the page's fetch helper so the screen can word 404s differently. */
export class HttpError extends Error {
  status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

/** Plain words for a failed load; never the raw error text. */
export function compareErrorMessage(error: unknown): string {
  if (error instanceof HttpError && error.status === 404) {
    return "One of these players isn't in our data. They may have left the league. Pick the players again.";
  }
  if (error instanceof HttpError) return "The server couldn't load these players just now. Try again in a minute.";
  return "We couldn't reach the server. Check your connection and try again.";
}
