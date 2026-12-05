import assert from "node:assert/strict";
import test from "node:test";
import { holdSentence, managersSentence, signedPoints, trendCaption, type ReplayCounts } from "./replaySummary.ts";

// Shape and numbers from analysis/fpl_decision_backtest/output/team_replay_gw10_summary.json
const gw10: ReplayCounts = {
  manager_count: 100,
  results: { median_delta: -232.5, teams_model_beat: 0, teams_model_lost: 100 },
  transfer_value_results: { median_delta: 27.5, paths_transfers_added_value: 60 },
  weekly_mean: [
    { gameweek: 11, cumulative_delta: -12.4 },
    { gameweek: 38, cumulative_delta: -237.54 },
  ],
};

test("signedPoints uses a real minus sign and one decimal", () => {
  assert.equal(signedPoints(27.5), "+27.5 points");
  assert.equal(signedPoints(-232.5), "−232.5 points");
  assert.equal(signedPoints(0), "0.0 points");
});

test("hold sentence states the transfer-versus-holding result", () => {
  assert.equal(
    holdSentence(gw10),
    "Against keeping the same squad all season, the model's transfers helped 60 of 100 teams (median +27.5 points).",
  );
  assert.equal(holdSentence({ ...gw10, transfer_value_results: undefined }), null);
});

test("managers sentence says plainly when the model lost to every team", () => {
  assert.equal(
    managersSentence(gw10),
    "Against what the real managers actually scored, it finished behind all 100 (median −232.5 points).",
  );
  const mixed = { ...gw10, results: { median_delta: 4, teams_model_beat: 55, teams_model_lost: 45 } };
  assert.equal(
    managersSentence(mixed),
    "Against what the real managers actually scored, it finished ahead of 55 of 100 (median +4.0 points).",
  );
});

test("trend caption names what the bars compare and where they end", () => {
  assert.equal(
    trendCaption(gw10),
    "Each bar is the model's running points total minus the real managers', averaged over the 100 teams. By GW38 it was 237.5 points behind.",
  );
  assert.equal(trendCaption({ ...gw10, weekly_mean: [] }), null);
});
