// What a card or panel should show for one load: still loading, failed,
// loaded but empty, or loaded. A failure must never read as "nothing there".

export type LoadState = "loading" | "failed" | "empty" | "ready";

export function loadState(load: { loading: boolean; failed: boolean; count: number | null }): LoadState {
  if (load.failed) return "failed";
  if (load.loading || load.count === null) return "loading";
  return load.count === 0 ? "empty" : "ready";
}

// A player's points on the gameweek pitch. Points that failed to load are
// "unavailable", never 0.
export type PointsStatus = "loading" | "failed" | "ready";
export type PointsView =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "points"; base: number; total: number };

export function pointsView(status: PointsStatus, points: number | undefined, multiplier: number): PointsView {
  if (status === "loading") return { kind: "loading" };
  // No row for this player in a feed that did load is also unknown, not zero.
  if (status === "failed" || points === undefined) return { kind: "unavailable" };
  return { kind: "points", base: points, total: points * multiplier };
}
