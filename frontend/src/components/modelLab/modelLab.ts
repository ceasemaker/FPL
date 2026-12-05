// Model Lab: the /api/forecast-lab/ payload and the helpers both editions use
// (the classic page and The Pink's). Plain TypeScript, so `npm test` can run it.

export interface Interval { mean: number; low: number; high: number; weeks: number }
export interface Evaluation {
  createdAt: string;
  version: string;
  testSeasons: string[];
  accuracy: { player_weeks: number; model_mae: number; form_mae: number; model_corr: number; form_corr: number };
  captain: {
    weeks: number;
    points_per_week: Record<string, number>;
    versus: Record<string, Interval>;
    by_season: Record<string, Record<string, number>>;
    regret: number;
  };
  lineup: { squad_weeks: number; points_per_week: Record<string, number>; versus: Record<string, Interval> };
  accepted: { captain: boolean; lineup: boolean };
}
export interface Pick { label: string; player: string; predicted: number | null; points: number | null }
export interface LabPayload {
  accepted: boolean;
  season: number | null;
  nextGameweek: number | null;
  nextDeadline: string | null;
  nextPickLogged: boolean;
  model: { version: string | null; trainedAt: string | null; trainingRows: number | null; trainedThrough: { season: number; gameweek: number } | null };
  evaluation: Evaluation | null;
  record: { gameweek: number; deadline: string | null; settled: boolean; picks: Record<string, Pick> }[];
  totals: Record<string, { label: string; points: number; weeks: number }>;
}

export const CAPTAIN_BASELINES: Record<string, string> = {
  elite: "Top-100 managers' captain",
  premium: "Priciest attacker who started last week",
  form: "Best form over the last six",
};
export const LINEUP_BASELINES: Record<string, string> = {
  manager: "The manager's own XI and captain",
  form: "XI and captain picked by form",
};
export const STRATEGY_ORDER = ["model", "ep_next", "most_captained", "premium_form"];
export const SHORT_LABELS: Record<string, string> = {
  model: "AeroFPL model",
  ep_next: "FPL expected points",
  most_captained: "FPL most captained",
  premium_form: "Priciest attacker",
};

// "What the model uses, and what it doesn't".
export const METHOD_NOTES = [
  "Four seasons of FPL gameweek data: minutes, starts, xG, xA, bonus and points, with last season's rates as the starting point for this one.",
  "Each club's recent xG for and against, and the same for its opponents; home or away; double and blank gameweeks.",
  "Not yet: team news history, bookmaker odds, or penalty duty. Live picks skip players FPL flags as injured or below a 75% chance of playing.",
  "Players with no FPL history (new signings, promoted squads) get no forecast rather than a guess.",
];

export const seasonLabel = (s: number | string) => `${s}/${String((Number(s) + 1) % 100).padStart(2, "0")}`;
export const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}`;
export const deadlineText = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function verdictOf(i: Interval): { word: string; tone: "better" | "worse" | "unclear" } {
  if (i.low > 0) return { word: "Better", tone: "better" };
  if (i.high < 0) return { word: "Worse", tone: "worse" };
  return { word: "No clear difference", tone: "unclear" };
}

/** Baselines the captain did not clearly beat (the range reaches zero or below). */
export const captainShortfalls = (ev: Evaluation) =>
  Object.entries(ev.captain.versus).filter(([, i]) => i.low <= 0).map(([k]) => k);

// ---- The Pink: the same results in plain words.

// Each rule as it reads inside a sentence.
const RULE_WORDS: Record<string, string> = {
  elite: "the top-100 managers' captain",
  premium: "the priciest attacker who started the week before",
  form: "the player in best form over the last six",
  manager: "the managers' own picks",
};

function list(words: string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** What the result means, as the reader should take it. */
export function resultWords(i: Interval): "Beat it" | "Lost to it" | "Too close to call" {
  const { tone } = verdictOf(i);
  return tone === "better" ? "Beat it" : tone === "worse" ? "Lost to it" : "Too close to call";
}

/**
 * One or two sentences on how the captain did against each simple rule over
 * the test, built only from the stored result. `accepted` is the server's
 * verdict, which can rest on a newer captain test than this summary.
 */
export function captainSentence(ev: Evaluation, accepted: boolean): string {
  const groups: Record<string, string[]> = { better: [], worse: [], unclear: [] };
  for (const key of Object.keys(CAPTAIN_BASELINES)) {
    const interval = ev.captain.versus[key];
    if (interval) groups[verdictOf(interval).tone].push(RULE_WORDS[key] ?? key);
  }
  const parts: string[] = [];
  if (groups.better.length) parts.push(`beat ${list(groups.better)}`);
  if (groups.worse.length) parts.push(`lost to ${list(groups.worse)}`);
  if (groups.unclear.length) parts.push(`could not be told apart from ${list(groups.unclear)}`);
  const [first, ...rest] = parts;
  const opening = `Tested on ${ev.captain.weeks} past gameweeks, our model's captain ${first}${rest.length ? `, but ${list(rest)}` : ""}.`;
  if (accepted) return `${opening} That passes the test.`;
  if (groups.worse.length || groups.unclear.length) return `${opening} It has to beat every rule to pass, so it stays experimental.`;
  return `${opening} It has not yet passed the full captain test, so it stays experimental.`;
}

/** Strategies with a scored total this season, most points first. */
export function liveTotals(totals: LabPayload["totals"]): { key: string; label: string; points: number; weeks: number }[] {
  return STRATEGY_ORDER.filter((key) => totals[key])
    .map((key) => ({ key, label: SHORT_LABELS[key] ?? totals[key].label, points: totals[key].points, weeks: totals[key].weeks }))
    .sort((a, b) => b.points - a.points);
}
