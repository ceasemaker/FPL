// The player page payload (/api/players/:id/page/) and the plain-English
// summary built from it. Shared by the classic page and The Pink.

export interface LogRow {
  matchId: string; kickoff: string | null; competitionId: number; competition: string; round: string; home: boolean;
  opp: { id: string; name: string; short: string }; res: "W" | "D" | "L" | null; gf: number | null; ga: number | null;
  started: boolean; minutes: number; unused: boolean; goals: number; assists: number; captain: boolean;
  gameweek: number | null; fpl: number | null; bonus: number | null; xg: number | null; xa: number | null;
}
export interface PlayerData {
  id: number; code: number; name: string; short: string; position: string; positionId: number;
  team: { id: string; name: string; short: string }; price: number | null; ownership: number; status: string; news: string; chance: number | null;
  fpl: { points: number; form: number; ppg: number; epNext: number | null; minutes: number; transfersInEvent: number; transfersOutEvent: number };
  season: number;
  byCompetition: { competitionId: number; competition: string; apps: number; starts: number; minutes: number; goals: number; assists: number }[];
  log: LogRow[];
  upcoming: { matchId: string; kickoff: string; competitionId: number; competition: string; home: boolean; opp: { id: string; name: string; short: string }; gameweek: number | null; difficulty: number | null }[];
  compare: { rows: { key: string; label: string; value: number | null; pct: number | null; decimals: number }[]; poolSize: number; positionName: string; minMinutes: number; qualified: boolean; smallSample: boolean; smallSampleMinutes: number };
  heatmaps: { gameweek: number }[];
}

export const POSITION_WORD: Record<string, string> = { GKP: "Goalkeeper", DEF: "Defender", MID: "Midfielder", FWD: "Forward" };
const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const said = (n: number) => words[n] ?? String(n);
const lower = (t: string) => t[0].toLowerCase() + t.slice(1);  // keeps acronyms like xG
const plural = (n: number, w: string) => `${said(n)} ${w}${n === 1 ? "" : "s"}`;

// Two plain sentences: what he's done, then where he stands out.
export function summary(d: PlayerData): string {
  const played = d.log.filter((r) => !r.unused);
  const mins = played.reduce((s, r) => s + r.minutes, 0);
  const g = played.reduce((s, r) => s + r.goals, 0), a = played.reduce((s, r) => s + r.assists, 0);
  const comps = new Set(played.map((r) => r.competitionId)).size;
  if (!played.length) return `${d.short} hasn't played for ${d.team.name || "his club"} yet this season.`;
  let text = `${d.short} has played ${mins.toLocaleString()} minutes in ${plural(played.length, "game")}${comps > 1 ? ` across ${said(comps)} competitions` : ""}: ${plural(g, "goal")} and ${plural(a, "assist")}.`;
  // Only numbers we actually have go into the sentence.
  const rows = d.compare.rows.filter((r) => r.value != null && r.pct != null && r.key !== "points");
  if (d.compare.qualified && rows.length) {
    const best = [...rows].sort((x, y) => (y.pct ?? 0) - (x.pct ?? 0))[0];
    const worst = [...rows].sort((x, y) => (x.pct ?? 0) - (y.pct ?? 0))[0];
    if ((best.pct ?? 0) >= 70) text += ` In the league${d.compare.smallSample ? " (a small sample so far)" : ""} his ${lower(best.label)} per 90 is better than ${best.pct}% of ${d.compare.positionName}`;
    else text += ` In the league he is around the middle of the ${d.compare.positionName} on most measures`;
    if (worst !== best && (worst.pct ?? 100) <= 30) text += `; his ${lower(worst.label)} is lower than most (better than only ${worst.pct}%).`;
    else text += ".";
  }
  return text;
}

