// How AeroFPL reads FPL's own price-change tracker (/api/price-changes/),
// shared by the classic tables and Price Monitor and The Pink's Players views.
// Pure functions only, so `npm test` can run them under Node.

export interface PriceProjection { offset: number; percent: number | null; likelihood: number | null }
export interface PriceChange {
  id: number;
  name: string;
  team: string | null;
  position: string;
  price: number;
  ownership: number | null;
  status: string | null;
  progress: number | null;
  predicted: number | null;
  likelihood: number | null;
  label: string;
  projections: PriceProjection[];
  hourlyRate: number | null;
  trend: "up" | "down" | "flat";
  lockedUntil: string | null;
  calibrating: boolean;
}

export type PriceDirection = "rise" | "drop" | "hold";

// FPL's likelihood score -5..+5: 4 or more is likely, 5 very likely.
export function direction(change: Pick<PriceChange, "likelihood"> | null): PriceDirection {
  const l = change?.likelihood ?? 0;
  return l >= 4 ? "rise" : l <= -4 ? "drop" : "hold";
}

// FPL's progress towards the next price change, only where FPL rates a rise or
// drop likely (the rule the badges use); 0 otherwise. Signed: below 0 is a fall.
export function likelyProgress(change: Pick<PriceChange, "likelihood" | "progress"> | null | undefined): number {
  return change && change.progress !== null && direction(change) !== "hold" ? change.progress : 0;
}

// "+62.0%", "−48.5%", or "—" when FPL gives no figure.
export const pct = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%`);

export type TrackerFilter = "all" | "rise" | "drop";

// The Price Monitor's list: everyone FPL tracks, or only the likely risers or fallers.
export function trackerRows<T extends Pick<PriceChange, "likelihood">>(players: T[], filter: TrackerFilter): T[] {
  return players.filter((p) => filter === "all" || direction(p) === filter);
}
