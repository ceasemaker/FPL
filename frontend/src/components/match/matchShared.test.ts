import { test } from "node:test";
import assert from "node:assert/strict";
import { pitchName, pitchPlacer, scorerName, type LineupPlayer, type MatchData } from "./matchModel.ts";
import { band, cellText, effectiveBasis, weekValue, type Fixture } from "./fixtureRuns.ts";

const player = (team: string, row: number, col: number, id: string): LineupPlayer => ({
  team_id: team, player_id: id, name: id, shirt: "1", position: "", position_side: "",
  formation_place: null, formation_row: row, formation_col: col,
  starter: true, captain: false, minute_on: null, minute_off: null,
});

// A home 4-4-2 and an away 4-3-3, just enough of MatchData for the placer.
const lineups = [
  player("h", 0, 0, "hgk"), ...[0, 1, 2, 3].map((c) => player("h", 1, c, `hd${c}`)), ...[0, 1, 2, 3].map((c) => player("h", 2, c, `hm${c}`)), ...[0, 1].map((c) => player("h", 3, c, `hf${c}`)),
  player("a", 0, 0, "agk"), ...[0, 1, 2, 3].map((c) => player("a", 1, c, `ad${c}`)), ...[0, 1, 2].map((c) => player("a", 2, c, `am${c}`)), ...[0, 1, 2].map((c) => player("a", 3, c, `af${c}`)),
];
const data = { home: { id: "h", name: "Home", short: "HOM" }, away: { id: "a", name: "Away", short: "AWA" }, lineups } as unknown as MatchData;

test("pitch names keep the surname and any lower-case particle", () => {
  assert.equal(pitchName("Bukayo Saka"), "Saka");
  assert.equal(pitchName("Virgil van Dijk"), "van Dijk");
  assert.equal(pitchName("Trent Alexander-Arnold"), "Alexander-Arnold");
  assert.equal(pitchName("Some Player (own goal)"), "Player");
  assert.equal(scorerName("Saka"), "Saka");
});

test("pitch names that run long fall back to the last word", () => {
  assert.equal(pitchName("Jan Paul van der Bergenhausen", 11), "Bergenhausen");
  assert.ok(pitchName("Alexis Mac Allister").length <= 11);
});

test("each side's slots never overlap: gaps match the formation", () => {
  const place = pitchPlacer(data);
  const back = place("h", { row: 1, col: 0 }, false);
  assert.equal(back.colGap, 20); // four in the row: five gaps across
  const mid = place("a", { row: 2, col: 1 }, false);
  assert.equal(mid.colGap, 25); // three in the row
  assert.equal(back.rowGap, 40 / 3);
  // Neighbours in a row sit one colGap apart, so a name no wider than that never meets the next one.
  const next = place("h", { row: 1, col: 1 }, false);
  assert.ok(Math.abs(Math.abs(next.top - back.top) - back.colGap) < 1e-9);
});

test("home attacks left to right on the wide pitch and up the phone pitch", () => {
  const place = pitchPlacer(data);
  const hgk = place("h", { row: 0, col: 0 }, false);
  const agk = place("a", { row: 0, col: 0 }, false);
  assert.ok(hgk.left < 50 && agk.left > 50);
  const hgkP = place("h", { row: 0, col: 0 }, true);
  const agkP = place("a", { row: 0, col: 0 }, true);
  assert.ok(hgkP.top > 50 && agkP.top < 50);
});

const fx = (over: Partial<Fixture>): Fixture => ({
  event: 15, opponent: "ARS", location: "H", difficulty: null, win_probability: null, odds_difficulty: null,
  clean_sheet: null, goals_for: null, goals_against: null, ...over,
});

test("a fixture with no rating gets band 0 and a dash, never a zero", () => {
  assert.equal(band(fx({}), "fdr"), 0);
  assert.equal(band(fx({}), "cs"), 0);
  assert.equal(cellText(fx({}), "cs"), "–");
  assert.equal(cellText(fx({}), "fdr"), "FDR –");
  assert.equal(weekValue([fx({})], "cs"), null);
});

test("bands run 1 (kindest) to 5 (hardest)", () => {
  assert.equal(band(fx({ clean_sheet: 0.5 }), "cs"), 1);
  assert.equal(band(fx({ clean_sheet: 0.1 }), "cs"), 5);
  assert.equal(band(fx({ goals_for: 2.1 }), "goals"), 1);
  assert.equal(band(fx({ difficulty: 4 }), "fdr"), 4);
});

test("without the fixture model the runs fall back to FPL difficulty", () => {
  assert.equal(effectiveBasis("cs", false), "fdr");
  assert.equal(effectiveBasis("goals", false), "fdr");
  assert.equal(effectiveBasis("odds", false), "odds");
  assert.equal(effectiveBasis("cs", true), "cs");
});
