import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTimeline, canDrawPitch, slots, squadSheets, stateAt, type LineupPlayer, type MatchData } from "./matchModel.ts";

const player = (team: string, n: number, over: Partial<LineupPlayer> = {}): LineupPlayer => ({
  team_id: team, player_id: `${team}-${n}`, name: `Player ${team}${n}`, shirt: String(n), position: n > 11 ? "Substitute" : "Defender", position_side: "",
  formation_place: null, formation_row: n > 11 ? null : Math.min(4, Math.floor(n / 3)), formation_col: n > 11 ? null : n % 3,
  starter: n <= 11, captain: false, minute_on: null, minute_off: null, ...over,
});
const side = (team: string, over: (n: number) => Partial<LineupPlayer> = () => ({})) => Array.from({ length: 13 }, (_, k) => player(team, k + 1, over(k + 1)));
const match = (lineups: LineupPlayer[], extra: Partial<MatchData> = {}): MatchData => ({
  matchId: "1", season: 2026, gameweek: 17, kickoff: null, status: "upcoming", competition: "Premier League", competitionId: 8, round: "", penalties: null,
  home: { id: "7", name: "Aston Villa", short: "AVL" }, away: { id: "2", name: "Leeds", short: "LEE" }, score: null, goals: [], events: [], momentum: [],
  lineups, teamStats: {}, players: [], fplDouble: [], detailsAvailable: false, playersAvailable: false, form: { home: [], away: [] }, h2h: [], odds: null, ...extra,
});

test("team sheets with formation slots for all 22 can be drawn on the pitch", () => {
  const d = match([...side("7"), ...side("2")]);
  assert.equal(canDrawPitch(d), true);
  const [home] = squadSheets(d);
  assert.deepEqual([home.starters.length, home.bench.map((p) => p.shirt)], [11, ["12", "13"]]);
});

test("a side without formation slots is listed, not drawn", () => {
  const noSlots = side("2", () => ({ formation_row: null, formation_col: null }));
  assert.equal(canDrawPitch(match([...side("7"), ...noSlots])), false);
  assert.equal(squadSheets(match([...side("7"), ...noSlots]))[1].starters.length, 11);
});

test("a squad with nobody marked as starting is one list, and an absent side is empty", () => {
  const d = match(side("7", () => ({ starter: false })));
  const [home, away] = squadSheets(d);
  assert.deepEqual([home.starters.length, home.bench.length, home.squad.length], [0, 0, 13]);
  assert.equal(away.squad.length, 0);
  assert.equal(canDrawPitch(d), false);
});

test("a live game read from the feed shows who is on now: the substitute on, the sent-off player marked", () => {
  const lineups = [
    ...side("7", (n) => (n === 8 ? { minute_off: 62 } : n === 12 ? { minute_on: 62 } : {})),
    ...side("2", (n) => (n === 5 ? { minute_off: 55 } : {})),
  ];
  const d = match(lineups, {
    status: "live", live: { period: "SecondHalf", clock: "64" }, score: [0, 0],
    events: [
      { minute: 36, period: 1, team_id: "7", kind: "yellow", player_name: "Player 73", other_player_name: "", detail: "" },
      { minute: 55, period: 2, team_id: "2", kind: "red", player_name: "Player 25", other_player_name: "", detail: "" },
      { minute: 62, period: 2, team_id: "7", kind: "sub", player_name: "Player 712", other_player_name: "Player 78", detail: "" },
    ],
  });
  const t = buildTimeline(d);
  const now = stateAt(d, t, slots(d), t.end - 1);
  const on = now.players.filter((p) => p.team_id === "7").map((p) => p.shirt);
  assert.equal(on.includes("12"), true);
  assert.equal(on.includes("8"), false);
  assert.deepEqual([now.men["7"], now.men["2"]], [11, 10]);
  assert.deepEqual(now.players.find((p) => p.player_id === "7-3")?.cards, ["yellow"]);
  assert.equal(now.players.find((p) => p.player_id === "2-5")?.sentOff, true);
  assert.deepEqual(now.events.map((e) => e.kind), ["yellow", "red", "sub"]);
});
