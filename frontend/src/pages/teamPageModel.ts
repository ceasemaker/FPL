import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { compById } from "../components/match/competitions";

// The Team page's data and logic, shared by the classic page and The Pink
// (components/pink/teams). The filters choose which games count
// (competition, venue, the last few); every total, the shot zones and the
// game-by-game xG follow them.

export type Stats = Record<string, number | null>;
export interface TeamMatch {
  matchId: string; kickoff: string | null; competitionId: number; competition: string; round: string; home: boolean;
  opp: { id: string; name: string; short: string }; status: "finished" | "upcoming"; gf: number | null; ga: number | null;
  res: "W" | "D" | "L" | null; penalties: [number, number] | null; formation: string; for: Stats | null; against: Stats | null;
}
export interface TableRow { team: string; name: string; short: string; pos: number; p: number; w: number; d: number; l: number; gf: number; ga: number; gd: number; pts: number }
export interface SquadRow {
  optaId: string; fplId: number | null; name: string; short: string; position: string; apps: number; starts: number; minutes: number;
  goals: number; assists: number; fplPoints: number | null; price: number | null; status: string | null; news: string; chance: number | null;
}
export interface Taker { id: number; name: string; count: number }
export type SetPieces = Record<"penalties" | "corners" | "freeKicks", Taker[]>;
export interface TeamData {
  team: { id: string; name: string; short: string }; season: number; seasons: number[]; table: TableRow[]; position: number | null;
  matches: TeamMatch[]; leagueAverages: Stats; squad: SquadRow[]; setPieces: SetPieces | null;
}
export type Group = "all" | "league" | "europe" | "cup";

// One club on the /teams index (GET /api/teams/). The table fields are
// missing before a club has a league row.
export interface ClubRow { id: string; name: string; short: string; pos?: number; p?: number; w?: number; d?: number; l?: number; gd?: number; pts?: number }
export interface ClubList { season: number; clubs: ClubRow[] }

export const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][(n % 100 - 20) % 10] ?? ["th", "st", "nd", "rd"][n % 100] ?? "th"}`;
export const seasonLabel = (s: number) => `${s}/${String((s + 1) % 100).padStart(2, "0")}`;
const words = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export const said = (n: number) => words[n] ?? String(n);

// Every stat summed over some games, for one side.
export function totals(ms: TeamMatch[], side: "for" | "against"): Stats {
  const out: Stats = {};
  for (const m of ms) for (const [k, v] of Object.entries(m[side] ?? {})) out[k] = (out[k] ?? 0) + (v ?? 0);
  return out;
}

// The plain-English paragraph under the club's name.
export function summary(d: TeamData, me: TableRow | undefined): string {
  const fin = d.matches.filter((m) => m.status === "finished");
  if (!fin.length) return `${d.team.name} haven't played yet in ${seasonLabel(d.season)}.`;
  const parts: string[] = [];
  if (me && me.p) parts.push(`${d.team.name} are ${ordinal(me.pos)} with ${me.pts} points from ${me.p} league games.`);
  const league = fin.filter((m) => m.competitionId === 8 && m.for?.expectedGoals != null && m.against);
  if (league.length >= 3) {
    const xg = league.reduce((s, m) => s + (m.for?.expectedGoals ?? 0), 0) / league.length;
    const xga = league.reduce((s, m) => s + (m.against?.expectedGoals ?? 0), 0) / league.length;
    const avg = d.leagueAverages.expectedGoals ?? 0;
    const desc = (v: number, lowIsGood: boolean) => { const r = v / (avg || 1); const good = lowIsGood ? r < 0.85 : r > 1.15; const bad = lowIsGood ? r > 1.15 : r < 0.85; return good ? "clearly better than" : bad ? "clearly worse than" : "close to"; };
    parts.push(`In the league they create ${xg.toFixed(2)} expected goals a game and allow ${xga.toFixed(2)}; the average team manages ${avg.toFixed(2)}, so their attack is ${desc(xg, false)} average and their defence ${desc(xga, true)} average.`);
  }
  let run = 0;
  const last = fin[fin.length - 1].res;
  for (let i = fin.length - 1; i >= 0 && fin[i].res !== "L"; i--) run++;
  const won5 = fin.slice(-5).filter((m) => m.res === "W").length;
  if (run >= 4) parts.push(`Unbeaten in ${said(run)} in all competitions.`);
  else if (last === "L") parts.push(`Lost their last game; ${said(won5)} wins in the last five in all competitions.`);
  else parts.push(`${won5 === 5 ? "Five wins from five" : `${said(won5)[0].toUpperCase()}${said(won5).slice(1)} win${won5 === 1 ? "" : "s"} in the last five`} in all competitions.`);
  return parts.join(" ");
}

// The club's payload, the filters (kept in the address) and the games they pick.
export function useTeamPage() {
  const { teamId } = useParams();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<TeamData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const season = params.get("season");
  const group = (params.get("comp") ?? "all") as Group;
  const venue = params.get("venue") ?? "all";
  const lastN = Number(params.get("last") ?? 0);
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (!v) next.delete(k); else next.set(k, v); }
    setParams(next, { replace: true });
  };

  useEffect(() => {
    let alive = true;
    setError(null);
    fetch(`/api/teams/${teamId}/${season ? `?season=${season}` : ""}`)
      .then((r) => { if (!r.ok) throw new Error(r.status === 404 ? "We don't have this club." : "Something went wrong loading this club. Try again in a minute."); return r.json() as Promise<TeamData>; })
      .then((d) => { if (alive) setData(d); })
      .catch((e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [teamId, season]);

  useEffect(() => { if (data) document.title = `${data.team.name} · AeroFPL`; }, [data]);

  const groups = useMemo(() => {
    const present = new Set((data?.matches ?? []).map((m) => compById(m.competitionId, m.competition).group));
    return ([["all", "Every competition"], ["league", "Premier League"], ["europe", "Europe"], ["cup", "Domestic cups"]] as [Group, string][])
      .filter(([k]) => k === "all" || present.has(k));
  }, [data]);

  const played = useMemo(() => {
    if (!data) return [];
    const rows = data.matches.filter((m) => m.status === "finished"
      && (group === "all" || compById(m.competitionId, m.competition).group === group)
      && (venue === "all" || (venue === "home") === m.home));
    return lastN ? rows.slice(-lastN) : rows;
  }, [data, group, venue, lastN]);
  const withStats = played.filter((m) => m.for && m.against);

  return { data, error, group, venue, lastN, set, groups, played, withStats };
}

// What the filtered games add up to; both editions print these.
export function teamFigures(t: ReturnType<typeof useTeamPage>, data: TeamData) {
  const { played, withStats, group, venue, groups } = t;
  const me = data.table.find((r) => r.team === data.team.id);
  const finished = data.matches.filter((m) => m.status === "finished");
  const upcoming = data.matches.filter((m) => m.status === "upcoming").slice(0, 6);
  const sum = (side: "for" | "against", k: string) => withStats.reduce((s, m) => s + (m[side]?.[k] ?? 0), 0);
  // Averages skip games without the stat (no xG outside the league).
  const per = (side: "for" | "against", k: string) => {
    const vals = withStats.map((m) => m[side]?.[k]).filter((v): v is number => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const withXg = withStats.filter((m) => m.for?.expectedGoals != null);
  const goalsFor = played.reduce((s, m) => s + (m.gf ?? 0), 0), goalsAgainst = played.reduce((s, m) => s + (m.ga ?? 0), 0);
  const record = { W: played.filter((m) => m.res === "W").length, D: played.filter((m) => m.res === "D").length, L: played.filter((m) => m.res === "L").length };
  const scope = `${group === "all" ? "" : `${groups.find(([k]) => k === group)?.[1]} `}${venue === "all" ? "" : `${venue} `}`;
  const goalsScored = withStats.reduce((s, m) => s + (m.for?.goals ?? m.gf ?? 0), 0);
  const goalsConceded = withStats.reduce((s, m) => s + (m.against?.goals ?? m.ga ?? 0), 0);
  return { me, finished, upcoming, sum, per, withXg, goalsFor, goalsAgainst, record, scope, goalsScored, goalsConceded };
}

// The rows of the "per game, for and against" comparison: label, stat key,
// decimal places, suffix.
export const FOR_AGAINST: [string, string, number?, string?][] = [
  ["Expected goals (xG)", "expectedGoals", 2],
  ["Shots", "totalScoringAtt", 1],
  ["Shots on target", "ontargetScoringAtt", 1],
  ["Shots inside the box", "attemptsIbox", 1],
  ["Big chances", "bigChanceCreated", 1],
  ["Touches in the opposition box", "touchesInOppBox", 1],
  ["Possession", "possessionPercentage", 0, "%"],
  ["Passes completed", "accuratePass", 0],
  ["Corners won", "wonCorners", 1],
];

// The squad table's sortable columns; players with no games and no FPL
// record are left out.
export const SQUAD_COLS: [keyof SquadRow, string][] = [["apps", "Apps"], ["minutes", "Mins"], ["goals", "Goals"], ["assists", "Assists"], ["fplPoints", "FPL pts"], ["price", "Price"]];
export const squadRows = (rows: SquadRow[], sort: keyof SquadRow) =>
  rows.filter((r) => r.apps > 0 || r.fplPoints != null).sort((a, b) => ((b[sort] as number) ?? -1) - ((a[sort] as number) ?? -1));

// The /teams index list.
export function useClubList() {
  const [data, setData] = useState<ClubList | null>(null);
  useEffect(() => { document.title = "Teams · AeroFPL"; fetch("/api/teams/").then((r) => r.json()).then(setData).catch(() => setData({ season: 0, clubs: [] })); }, []);
  return data;
}
