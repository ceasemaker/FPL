// Before kick-off: how the estimated XI is laid out and worded (pure, so it can be tested).
import type { LikelyPlayer, LikelySide, MatchData } from "./matchModel";

// The estimate is only for a match that has not started and whose teams have not been
// named: once the clubs' line-ups are in (or the game is on or over) it is not shown.
export function shownLikelyXI(d: Pick<MatchData, "status" | "lineupsConfirmed" | "likelyXI">): MatchData["likelyXI"] {
  return d.status === "upcoming" && !d.lineupsConfirmed ? d.likelyXI ?? null : null;
}
// Team news is FPL's flags before kick-off; not shown once the game is on or over.
export function shownTeamNews(d: Pick<MatchData, "status" | "teamNews">): MatchData["teamNews"] {
  return d.status === "upcoming" ? d.teamNews ?? null : null;
}

const LINES: [string, string][] = [["GK", "Goalkeeper"], ["DEF", "Defenders"], ["MID", "Midfielders"], ["FWD", "Forwards"]];

// The eleven in rows from the back, in FPL's positions; a line nobody is in is left out.
export function xiLines(players: LikelyPlayer[]): { code: string; label: string; players: LikelyPlayer[] }[] {
  return LINES.map(([code, label]) => ({ code, label, players: players.filter((p) => p.position === code) })).filter((l) => l.players.length > 0);
}

const WORDS = ["", "one", "two", "three", "four", "five"];
// The label always says how many games the estimate really rests on.
export function xiBasis(side: LikelySide): string {
  return `Estimated from the last ${WORDS[side.games] || side.games} league games, not a confirmed team.`;
}
