import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRows, leagueForm, nextSort, sortRows, type Calendar, type Ticker } from "./leagueTable.ts";

const side = (id: string, name: string) => ({ id, name, short: name.slice(0, 3).toUpperCase() });
const ars = side("3", "Arsenal"), che = side("8", "Chelsea"), liv = side("14", "Liverpool");

const cal: Calendar = {
  matches: [
    { matchId: "m1", kickoff: "2026-11-01T15:00:00+00:00", competitionId: 8, home: ars, away: che, status: "finished", score: [2, 1] },
    { matchId: "m2", kickoff: "2026-11-08T15:00:00+00:00", competitionId: 8, home: liv, away: ars, status: "finished", score: [1, 1] },
    { matchId: "m3", kickoff: "2026-11-11T19:45:00+00:00", competitionId: 2, home: ars, away: liv, status: "finished", score: [0, 3] }, // League Cup: not form
    { matchId: "m4", kickoff: "2026-11-15T15:00:00+00:00", competitionId: 8, home: che, away: ars, status: "finished", score: [3, 0] },
    { matchId: "m5", kickoff: "2026-11-22T15:00:00+00:00", competitionId: 8, home: ars, away: liv, status: "live", score: [1, 0] },   // still playing
    { matchId: "m6", kickoff: "2026-11-29T15:00:00+00:00", competitionId: 8, home: ars, away: liv, status: "upcoming", score: null },
  ],
};

test("form is league results only, finished, oldest first, from the club's side", () => {
  const form = leagueForm(cal, "3");
  assert.deepEqual(form.map((g) => g.res), ["W", "D", "L"]);
  assert.deepEqual(form.map((g) => [g.gf, g.ga]), [[2, 1], [1, 1], [0, 3]]);
  assert.deepEqual(form.map((g) => g.home), [true, false, false]);
  assert.equal(form[1].opp, "Liverpool");
});

test("form keeps only the last five", () => {
  const many: Calendar = { matches: Array.from({ length: 7 }, (_, i) => ({ matchId: `g${i}`, kickoff: `2026-10-0${i + 1}T15:00:00+00:00`, competitionId: 8, home: ars, away: che, status: "finished" as const, score: [i, 0] as [number, number] })) };
  assert.deepEqual(leagueForm(many, "3").map((g) => g.matchId), ["g2", "g3", "g4", "g5", "g6"]);
});

const ticker: Ticker = {
  start_gameweek: 14, end_gameweek: 16,
  teams: [
    { team_id: 1, team_name: "Arsenal", team_short_name: "ARS", avg_difficulty: 3, fixtures: [
      { event: 14, opponent: "CHE", location: "H", difficulty: 3, fixture_id: 1 },
      { event: 16, opponent: "LIV", location: "A", difficulty: 4, fixture_id: 2 },
      { event: 16, opponent: "BOU", location: "H", difficulty: 2, fixture_id: 3 },
    ] },
  ],
};

test("rows join fixtures by short name, with blanks and doubles kept per gameweek", () => {
  const [row, other] = buildRows([{ id: "3", name: "Arsenal", short: "ARS", pos: 1 }, { id: "8", name: "Chelsea", short: "CHE", pos: 2 }], ticker, cal);
  assert.deepEqual(row.next?.map((s) => [s.gw, s.games.length]), [[14, 1], [15, 0], [16, 2]]);
  assert.equal(row.nextAvg, 3);
  assert.equal(row.formPts, 4);
  assert.equal(other.next, null, "no ticker row means no fixtures, not an empty run");
});

test("a feed that didn't load leaves its columns null, never zero", () => {
  const [row] = buildRows([{ id: "3", name: "Arsenal", short: "ARS", pos: 1 }], null, null);
  assert.equal(row.form, null);
  assert.equal(row.formPts, null);
  assert.equal(row.next, null);
  assert.equal(row.nextAvg, null);
});

test("sorting puts missing values last in either direction and breaks ties by position", () => {
  const rows = buildRows([
    { id: "a", name: "A", short: "A", pos: 1, pts: 30 },
    { id: "b", name: "B", short: "B", pos: 2, pts: 30 },
    { id: "c", name: "C", short: "C", pos: 3 },
    { id: "d", name: "D", short: "D", pos: 4, pts: 10 },
  ], null, null);
  assert.deepEqual(sortRows(rows, "pts", "descending").map((r) => r.id), ["a", "b", "d", "c"]);
  assert.deepEqual(sortRows(rows, "pts", "ascending").map((r) => r.id), ["d", "a", "b", "c"]);
  assert.deepEqual(sortRows(rows, "name", "descending").map((r) => r.id), ["d", "c", "b", "a"]);
});

test("a new column starts in its natural direction; the same column flips", () => {
  assert.deepEqual(nextSort({ key: "pos", dir: "ascending" }, "pts"), { key: "pts", dir: "descending" });
  assert.deepEqual(nextSort({ key: "pts", dir: "descending" }, "pts"), { key: "pts", dir: "ascending" });
  assert.deepEqual(nextSort({ key: "pts", dir: "descending" }, "next"), { key: "next", dir: "ascending" });
});
