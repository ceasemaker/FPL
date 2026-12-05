// Plain-words summary of the team-path replay. The replay has two comparisons, and the
// page must say both: the model's transfers against keeping the same squad, and the
// model's whole path against what the real managers actually scored.

export interface ReplayCounts {
  manager_count: number;
  results: {
    median_delta: number;
    teams_model_beat: number;
    teams_model_lost: number;
  };
  transfer_value_results?: {
    median_delta: number;
    paths_transfers_added_value: number;
  };
  weekly_mean: Array<{ gameweek: number; cumulative_delta: number }>;
}

export const signedPoints = (value: number, digits = 1) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)} points`;

/** "helped 60 of 100 teams" style count against the total. */
const countOf = (count: number, total: number) => (count === total ? `all ${total}` : `${count} of ${total}`);

export function holdSentence(replay: ReplayCounts): string | null {
  const hold = replay.transfer_value_results;
  if (!hold) return null;
  return `Against keeping the same squad all season, the model's transfers helped ${countOf(hold.paths_transfers_added_value, replay.manager_count)} teams (median ${signedPoints(hold.median_delta)}).`;
}

export function managersSentence(replay: ReplayCounts): string {
  const { teams_model_beat: beat, teams_model_lost: lost, median_delta: median } = replay.results;
  const n = replay.manager_count;
  const verdict =
    beat === 0 && lost === n ? `it finished behind all ${n}`
      : lost === 0 && beat === n ? `it finished ahead of all ${n}`
        : `it finished ahead of ${beat} of ${n}`;
  return `Against what the real managers actually scored, ${verdict} (median ${signedPoints(median)}).`;
}

/** Caption for the bar chart, which shows the real-manager comparison, not the hold one. */
export function trendCaption(replay: ReplayCounts): string | null {
  const last = replay.weekly_mean[replay.weekly_mean.length - 1];
  if (!last) return null;
  const gap = Math.abs(last.cumulative_delta).toFixed(1);
  const where = last.cumulative_delta < 0 ? `${gap} points behind` : last.cumulative_delta > 0 ? `${gap} points ahead` : "level";
  return `Each bar is the model's running points total minus the real managers', averaged over the ${replay.manager_count} teams. By GW${last.gameweek} it was ${where}.`;
}
