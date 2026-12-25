import assert from "node:assert/strict";
import test from "node:test";
import { compareErrorMessage, hasRadarData, HttpError, parseCompareIds, recentForm } from "./compareModel.ts";

test("reads player ids from the address and drops anything that is not one", () => {
  assert.deepEqual(parseCompareIds("426,430"), [426, 430]);
  assert.deepEqual(parseCompareIds(null), []);
  assert.deepEqual(parseCompareIds(""), []);
  assert.deepEqual(parseCompareIds("426,,abc,-3,1.5,0, 430 ,426"), [426, 430]);
  assert.deepEqual(parseCompareIds("1,2,3,4,5,6"), [1, 2, 3, 4]);
});

test("recent form is the latest gameweeks first, with opponents named", () => {
  const rows = recentForm([
    { game_week: 1, fixtures: [{ opponent: "LIV", was_home: true }], total_points: 2, minutes: 90 },
    { game_week: 2, fixtures: [], total_points: 1, minutes: 20 },
    { game_week: 3, fixtures: [{ opponent: "ARS", was_home: false }, { opponent: "CHE", was_home: true }], total_points: 15, minutes: 180, goals_scored: 2, bonus: 3 },
  ], 2);
  assert.deepEqual(rows.map((r) => r.event), [3, 2]);
  assert.equal(rows[0].opponents, "ARS (A), CHE (H)");
  assert.equal(rows[0].total_points, 15);
  assert.equal(rows[0].assists, 0);
  assert.equal(rows[1].opponents, "Opponent not available");
});

test("a gameweek his club has not played yet is not shown as a zero", () => {
  const rows = recentForm([
    { game_week: 16, fixtures: [{ opponent: "ARS", was_home: false }], total_points: 15, minutes: 90 },
    { game_week: 17, fixtures: [], total_points: 0, minutes: 0 },
  ]);
  assert.deepEqual(rows.map((r) => r.event), [16]);
});

test("recent form survives a missing or malformed list", () => {
  assert.deepEqual(recentForm(null), []);
  assert.deepEqual(recentForm({ error: "Player not found" } as never), []);
});

test("the attributes panel only counts as present when a player has a number to draw", () => {
  assert.equal(hasRadarData({ players: [] }), false);
  assert.equal(hasRadarData({ error: "No radar attributes found for this player" }), false);
  assert.equal(hasRadarData(null), false);
  assert.equal(hasRadarData({ players: [{ attributes: { attacking: null, defending: null } }] }), false);
  assert.equal(hasRadarData({ players: [null, { attributes: { attacking: 71, defending: null } }] }), true);
});

test("load failures are worded for people, not as raw errors", () => {
  assert.match(compareErrorMessage(new HttpError(404)), /isn't in our data/);
  assert.match(compareErrorMessage(new HttpError(500)), /Try again in a minute/);
  assert.match(compareErrorMessage(new TypeError("Failed to fetch")), /couldn't reach the server/);
  for (const e of [new HttpError(500), new TypeError("Failed to fetch")]) {
    assert.doesNotMatch(compareErrorMessage(e), /Failed to fetch|HTTP|500/);
  }
});
