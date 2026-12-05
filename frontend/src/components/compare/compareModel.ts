// Compare players: the types and rules shared by the classic /compare page and
// The Pink's Compare view. Pure functions only (no React), so `npm test` can
// run them under Node. The data comes from useComparePlayers.

export interface FixtureHistory {
  event: number;
  opponent_team: string;
  opponent_team_short: string;
  was_home: boolean;
  total_points: number;
  minutes: number;
  goals_scored: number;
  assists: number;
  clean_sheets: number;
  bonus: number;
}

export interface EuropeanMatch {
  event_id: string;
  date: string | null;
  competition: string;
  competition_short: string;
  home_team: string;
  away_team: string;
  home_score: number | null;
  away_score: number | null;
  minutes_played: number;
  goals: number;
  assists: number;
  yellow_cards: number;
  red_cards: number;
  rating: number | null;
}

export interface UpcomingFixture {
  event: number;
  opponent: string | null;
  is_home: boolean;
  difficulty: number | null;
}

export interface UpcomingPrediction {
  game_week: number;
  predicted_points: number;
  clean_sheet_prob: number | null;
  goal_prob: number | null;
  assist_prob: number | null;
  bonus_prob: number | null;
}

export interface DetailedPlayer {
  // Basic Info
  id: number;
  first_name: string;
  second_name: string;
  web_name: string;
  team: string | null;
  team_id: number | null;
  team_code: number | null;
  element_type: number;
  image_url: string | null;
  status: string | null;
  news: string | null;
  news_added: string | null;
  
  // Cost & Ownership
  now_cost: number;
  cost_change_event: number | null;
  cost_change_start: number | null;
  selected_by_percent: number | null;
  
  // Points & Form
  /** Official FPL expected points for the current and next gameweek. */
  ep_this: number | null;
  ep_next: number | null;
  total_points: number;
  event_points: number | null;
  points_per_game: number | null;
  form: number | null;
  value_form: number | null;
  value_season: number | null;
  
  // Transfers
  transfers_in: number | null;
  transfers_in_event: number | null;
  transfers_out: number | null;
  transfers_out_event: number | null;
  
  // Performance Stats
  minutes: number | null;
  goals_scored: number | null;
  assists: number | null;
  clean_sheets: number | null;
  goals_conceded: number | null;
  own_goals: number | null;
  penalties_saved: number | null;
  penalties_missed: number | null;
  yellow_cards: number | null;
  red_cards: number | null;
  saves: number | null;
  bonus: number | null;
  bps: number | null;
  starts: number | null;
  
  // Advanced Stats (ICT)
  influence: number | null;
  creativity: number | null;
  threat: number | null;
  ict_index: number | null;
  
  // Expected Stats
  expected_goals: number | null;
  expected_assists: number | null;
  expected_goal_involvements: number | null;
  expected_goals_conceded: number | null;
  
  // Per 90 Stats
  expected_goals_per_90: number | null;
  expected_assists_per_90: number | null;
  expected_goal_involvements_per_90: number | null;
  expected_goals_conceded_per_90: number | null;
  goals_conceded_per_90: number | null;
  saves_per_90: number | null;
  starts_per_90: number | null;
  clean_sheets_per_90: number | null;
  
  // Rankings
  influence_rank: number | null;
  creativity_rank: number | null;
  threat_rank: number | null;
  ict_index_rank: number | null;
  now_cost_rank: number | null;
  form_rank: number | null;
  points_per_game_rank: number | null;
  selected_rank: number | null;
  
  // Set Pieces
  corners_and_indirect_freekicks_order: number | null;
  direct_freekicks_order: number | null;
  penalties_order: number | null;
  
  // Fixtures
  avg_fdr: number | null;
  upcoming_fixtures?: UpcomingFixture[];
  next_gameweek?: number;

  // Predicted points for the next gameweeks
  upcoming_predictions?: UpcomingPrediction[];
  
  // Chance of Playing
  chance_of_playing_this_round: number | null;
  chance_of_playing_next_round: number | null;
  
  // Recent fixture history (populated separately)
  fixtureHistory?: FixtureHistory[];
  
  // European/Other competition matches (populated separately)
  europeanMatches?: EuropeanMatch[];
}

export const POSITION_SHORT: Record<number, string> = { 1: "GK", 2: "DEF", 3: "MID", 4: "FWD" };

export function formatPrice(nowCost: number | null): string {
  if (nowCost === null || nowCost === undefined) return "—";
  return `£${(nowCost / 10).toFixed(1)}m`;
}

export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return "—";
  return value.toFixed(digits);
}

/** Sum of predicted points across the horizon we hold predictions for. */
export function projectedTotal(player: DetailedPlayer): number | null {
  const predictions = player.upcoming_predictions ?? [];
  if (!predictions.length) return null;
  return predictions.reduce((total, p) => total + p.predicted_points, 0);
}

export function nextGameweekProjection(player: DetailedPlayer): number | null {
  return player.upcoming_predictions?.[0]?.predicted_points ?? null;
}

/** Share of available minutes played, as a rough start-security signal. */
export function minutesShare(player: DetailedPlayer): number | null {
  const minutes = player.minutes ?? 0;
  const starts = player.starts ?? 0;
  if (!minutes && !starts) return null;
  return starts > 0 ? minutes / (starts * 90) : 0;
}

export function availabilityLabel(player: DetailedPlayer): { text: string; tone: "ok" | "warn" | "risk" } {
  const chance = player.chance_of_playing_next_round;
  if (player.status === "u") return { text: "Unavailable", tone: "risk" };
  if (chance !== null && chance !== undefined && chance < 100) {
    return { text: `${chance}% chance`, tone: chance <= 50 ? "risk" : "warn" };
  }
  if (player.status && player.status !== "a") return { text: "Flagged", tone: "warn" };
  return { text: "Available", tone: "ok" };
}

/**
 * Indexes of the players holding the best value for a metric, so the winner of
 * each decision row can be highlighted. Ties highlight every tied player.
 */
export function bestIndexes(
  players: DetailedPlayer[],
  accessor: (player: DetailedPlayer) => number | null,
  higherIsBetter = true,
): Set<number> {
  const values = players.map(accessor);
  const present = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (present.length < 2) return new Set();
  const best = higherIsBetter ? Math.max(...present) : Math.min(...present);
  const winners = new Set<number>();
  values.forEach((value, index) => {
    if (value !== null && value === best) winners.add(index);
  });
  return winners;
}

/**
 * One row of a comparison: a number per player, how to print it, and which
 * way is better. `source` says whose number it is ("official" FPL's own,
 * "estimate" our model's); `missing` is the word to print where a player has
 * none (the classic page prints "—").
 */
export interface Metric {
  key: string;
  label: string;
  hint?: string;
  value: (player: DetailedPlayer) => number | null;
  format: (value: number | null) => string;
  higherIsBetter?: boolean;
  source?: "official" | "estimate";
  missing?: string;
}

const oneDp = (v: number | null) => formatNumber(v, 1);
const whole = (v: number | null) => (v === null ? "—" : String(v));
const order = (v: number | null) => (v === null ? "—" : `#${v}`);

/** The decision snapshot: the handful of numbers that actually pick a player. */
export function decisionMetrics(players: DetailedPlayer[]): Metric[] {
  const nextGameweek = players.find((p) => p.next_gameweek)?.next_gameweek ?? null;
  const hasPredictions = players.some((p) => (p.upcoming_predictions ?? []).length > 0);
  const hasOfficialExpected = players.some((p) => p.ep_next !== null && p.ep_next !== undefined);
  const horizon = Math.max(0, ...players.map((p) => (p.upcoming_predictions ?? []).length));
  const metrics: Metric[] = [];
  if (hasOfficialExpected) {
    metrics.push({ key: "ep_next", label: nextGameweek ? `Expected points GW${nextGameweek}` : "Expected points", value: (p) => p.ep_next, format: oneDp, hint: "Official FPL projection", source: "official", missing: "none" });
  }
  if (hasPredictions) {
    metrics.push(
      { key: "model_next", label: nextGameweek ? `Model projection GW${nextGameweek}` : "Model projection", value: nextGameweekProjection, format: oneDp, hint: "Stored model output", source: "estimate", missing: "no projection" },
      { key: "model_total", label: horizon > 1 ? `Model projection, next ${horizon} GWs` : "Model projection total", value: projectedTotal, format: oneDp, source: "estimate", missing: "no projection" },
    );
  }
  metrics.push(
    { key: "form", label: "Form", value: (p) => p.form, format: oneDp, missing: "no form" },
    { key: "ppg", label: "Points per game", value: (p) => p.points_per_game, format: oneDp, missing: "no games" },
    { key: "total_points", label: "Total points", value: (p) => p.total_points, format: whole },
    { key: "price", label: "Price", value: (p) => p.now_cost, format: formatPrice, higherIsBetter: false },
    { key: "ownership", label: "Ownership", value: (p) => p.selected_by_percent, format: (v) => (v === null ? "—" : `${v.toFixed(1)}%`), higherIsBetter: false, hint: "Lower ownership is the differential play", missing: "not known" },
    { key: "avg_fdr", label: "Next 3 fixture difficulty", value: (p) => p.avg_fdr, format: oneDp, higherIsBetter: false, missing: "no fixtures" },
  );
  return metrics;
}

/** Minutes and start risk: will they actually play? */
export const MINUTES_METRICS: Metric[] = [
  { key: "starts", label: "Starts", value: (p) => p.starts, format: whole, missing: "not known" },
  { key: "minutes", label: "Minutes", value: (p) => p.minutes, format: (v) => (v === null ? "—" : v.toLocaleString()), missing: "not known" },
  {
    key: "minutes_per_start",
    label: "Minutes per start",
    value: (p) => {
      const share = minutesShare(p);
      return share === null ? null : Math.round(share * 90);
    },
    format: (v) => (v === null ? "—" : `${v}'`),
    missing: "no starts",
  },
];

/** Set-piece role: order in the queue (1 is first choice). */
export const SET_PIECE_METRICS: Metric[] = [
  { key: "penalties", label: "Penalties", value: (p) => p.penalties_order, format: order, higherIsBetter: false, missing: "not listed" },
  { key: "direct_freekicks", label: "Direct free kicks", value: (p) => p.direct_freekicks_order, format: order, higherIsBetter: false, missing: "not listed" },
  { key: "corners", label: "Corners", value: (p) => p.corners_and_indirect_freekicks_order, format: order, higherIsBetter: false, missing: "not listed" },
];

/** Everything else, out of the decision path: label and printed value per player. */
export interface StatGroupDef { title: string; rows: { label: string; value: (player: DetailedPlayer) => string | number }[] }
export const ALL_STAT_GROUPS: StatGroupDef[] = [
  {
    title: "Points & value",
    rows: [
      { label: "Event points", value: (p) => p.event_points ?? "—" },
      { label: "Value (form)", value: (p) => p.value_form ?? "—" },
      { label: "Value (season)", value: (p) => p.value_season ?? "—" },
      { label: "Price change (GW)", value: (p) => formatPrice(p.cost_change_event) },
      { label: "Price change (season)", value: (p) => formatPrice(p.cost_change_start) },
    ],
  },
  {
    title: "Transfers",
    rows: [
      { label: "In (GW)", value: (p) => (p.transfers_in_event ?? 0).toLocaleString() },
      { label: "Out (GW)", value: (p) => (p.transfers_out_event ?? 0).toLocaleString() },
      { label: "In (season)", value: (p) => (p.transfers_in ?? 0).toLocaleString() },
      { label: "Out (season)", value: (p) => (p.transfers_out ?? 0).toLocaleString() },
    ],
  },
  {
    title: "Attacking & defending",
    rows: [
      { label: "Goals", value: (p) => p.goals_scored ?? 0 },
      { label: "Assists", value: (p) => p.assists ?? 0 },
      { label: "Clean sheets", value: (p) => p.clean_sheets ?? 0 },
      { label: "Goals conceded", value: (p) => p.goals_conceded ?? 0 },
      { label: "Saves", value: (p) => p.saves ?? 0 },
      { label: "Bonus", value: (p) => p.bonus ?? 0 },
      { label: "BPS", value: (p) => p.bps ?? 0 },
      { label: "Yellow cards", value: (p) => p.yellow_cards ?? 0 },
      { label: "Red cards", value: (p) => p.red_cards ?? 0 },
    ],
  },
  {
    title: "ICT index",
    rows: [
      { label: "Influence", value: (p) => formatNumber(p.influence, 1) },
      { label: "Creativity", value: (p) => formatNumber(p.creativity, 1) },
      { label: "Threat", value: (p) => formatNumber(p.threat, 1) },
      { label: "ICT index", value: (p) => formatNumber(p.ict_index, 1) },
    ],
  },
  {
    title: "Expected stats",
    rows: [
      { label: "xG", value: (p) => formatNumber(p.expected_goals, 2) },
      { label: "xA", value: (p) => formatNumber(p.expected_assists, 2) },
      { label: "xGI", value: (p) => formatNumber(p.expected_goal_involvements, 2) },
      { label: "xGC", value: (p) => formatNumber(p.expected_goals_conceded, 2) },
      { label: "xG per 90", value: (p) => formatNumber(p.expected_goals_per_90, 2) },
      { label: "xA per 90", value: (p) => formatNumber(p.expected_assists_per_90, 2) },
      { label: "xGI per 90", value: (p) => formatNumber(p.expected_goal_involvements_per_90, 2) },
      { label: "Clean sheets per 90", value: (p) => formatNumber(p.clean_sheets_per_90, 2) },
    ],
  },
  {
    title: "Rankings",
    rows: [
      { label: "Form rank", value: (p) => p.form_rank ?? "—" },
      { label: "Points per game rank", value: (p) => p.points_per_game_rank ?? "—" },
      { label: "ICT rank", value: (p) => p.ict_index_rank ?? "—" },
      { label: "Threat rank", value: (p) => p.threat_rank ?? "—" },
      { label: "Creativity rank", value: (p) => p.creativity_rank ?? "—" },
      { label: "Selected rank", value: (p) => p.selected_rank ?? "—" },
    ],
  },
];
