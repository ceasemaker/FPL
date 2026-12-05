import { test } from "node:test";
import assert from "node:assert/strict";
import type { Player } from "../../hooks/usePlayers";
import { byOwnership, calculateBestValue, filterPlayers, matchesSearch, nextSort, positionLabel, sortPlayers } from "./playersModel.ts";
import { direction, likelyProgress, pct, trackerRows } from "../priceChange/priceModel.ts";
import { addCandidates, band, watchRows, type WatchPayload, type WatchPlayer } from "../watchlist/watchlistModel.ts";
import { defconRows, defconThreshold, hitRatePerMillion, type DefconRow } from "../defcon/defconModel.ts";
import { bestIndexes, type DetailedPlayer } from "../compare/compareModel.ts";

const player = (over: Partial<Player>): Player => ({
  id: 1, first_name: "Test", second_name: "Player", web_name: "Player", team: "ARS", team_id: 1, team_code: 3,
  now_cost: 60, total_points: 50, form: 4, avg_fdr: 3, element_type: 3, image_url: null, status: "a",
  goals_scored: 0, assists: 0, expected_goals: null, expected_assists: null, clean_sheets: 0, expected_clean_sheets: 0,
  points_last_3: 12, minutes_last_3: 270, news: null, news_added: null, chance: null, selected_by_percent: 5, set_pieces: [],
  ...over,
});

test("positions: FPL element types, a word for anything else", () => {
  assert.equal(positionLabel(1), "GKP");
  assert.equal(positionLabel(4), "FWD");
  assert.equal(positionLabel(9), "—");
  assert.equal(positionLabel(9, "-"), "-");
});

test("best value is points per 90 per £1m, 0 without minutes", () => {
  assert.equal(calculateBestValue(player({ points_last_3: 12, minutes_last_3: 270, now_cost: 60 })), 4 / 6);
  assert.equal(calculateBestValue(player({ minutes_last_3: 0 })), 0);
});

test("search ignores accents and case and matches club", () => {
  const p = player({ web_name: "Ødegaard", first_name: "Martin", second_name: "Ødegaard", team: "ARS" });
  assert.ok(matchesSearch(p, "odegaard"));
  assert.ok(matchesSearch(p, "martin ode"));
  assert.ok(matchesSearch(p, "ars"));
  assert.ok(!matchesSearch(p, "salah"));
  assert.ok(matchesSearch(p, "  "));
});

test("filters: position, club, price in £m, fixtures, availability", () => {
  const a = player({ id: 1, element_type: 2, team: "ARS", now_cost: 55, avg_fdr: 2 });
  const b = player({ id: 2, element_type: 3, team: "LIV", now_cost: 130, avg_fdr: 4 });
  const c = player({ id: 3, element_type: 3, team: "LIV", now_cost: 80, avg_fdr: null });
  const all = [a, b, c];
  assert.deepEqual(filterPlayers(all, { position: "3" }).map((p) => p.id), [2, 3]);
  assert.deepEqual(filterPlayers(all, { team: "ARS" }).map((p) => p.id), [1]);
  assert.deepEqual(filterPlayers(all, { minPrice: 8, maxPrice: 12.9 }).map((p) => p.id), [3]);
  // No fixtures isn't a hard run: he stays in.
  assert.deepEqual(filterPlayers(all, { maxFdr: 3 }).map((p) => p.id), [1, 3]);
  assert.deepEqual(filterPlayers(all, {}, (p) => p.id !== 2).map((p) => p.id), [1, 3]);
});

test("sorting: new column starts high to low, same column flips", () => {
  const s = nextSort({ field: "total_points", direction: "desc" }, "now_cost");
  assert.deepEqual(s, { field: "now_cost", direction: "desc" });
  assert.deepEqual(nextSort(s, "now_cost"), { field: "now_cost", direction: "asc" });
  assert.deepEqual(nextSort(s, "web_name", "asc"), { field: "web_name", direction: "asc" });
  const list = [player({ id: 1, now_cost: 50 }), player({ id: 2, now_cost: 90 }), player({ id: 3, now_cost: 70 })];
  assert.deepEqual(sortPlayers(list, { field: "now_cost", direction: "desc" }).map((p) => p.id), [2, 3, 1]);
  assert.deepEqual(sortPlayers(list, { field: "price_change", direction: "desc" }, (id) => (id === 3 ? 80 : 0)).map((p) => p.id)[0], 3);
  assert.deepEqual(byOwnership([player({ id: 1, selected_by_percent: 2 }), player({ id: 2, selected_by_percent: null }), player({ id: 3, selected_by_percent: 40 })]).map((p) => p.id), [3, 1, 2]);
});

test("price moves only show where FPL rates them likely", () => {
  assert.equal(direction({ likelihood: 4 }), "rise");
  assert.equal(direction({ likelihood: -5 }), "drop");
  assert.equal(direction({ likelihood: 3 }), "hold");
  assert.equal(direction(null), "hold");
  assert.equal(likelyProgress({ likelihood: 5, progress: 82 }), 82);
  assert.equal(likelyProgress({ likelihood: 2, progress: 82 }), 0);
  assert.equal(likelyProgress({ likelihood: -4, progress: null }), 0);
  assert.equal(pct(62), "+62.0%");
  assert.equal(pct(-48.5), "−48.5%");
  assert.equal(pct(null), "—");
  const rows = [{ likelihood: 5 }, { likelihood: 0 }, { likelihood: -4 }];
  assert.equal(trackerRows(rows, "all").length, 3);
  assert.deepEqual(trackerRows(rows, "drop"), [{ likelihood: -4 }]);
});

const watch = (over: Partial<WatchPlayer>): WatchPlayer => ({
  id: 1, name: "A", team: "Arsenal", teamShort: "ARS", position: "DEF", price: 50, form: 3, points: 40, ownership: 10,
  status: "a", news: "", chance: null, projected: {}, fixtures: {}, rotation: null, ...over,
});

test("watchlist: bands, order, and who can be added", () => {
  assert.equal(band({ opp: "LIV", home: true, difficulty: 4, cleanSheet: 0.5, goals: null }, "DEF"), 1);
  assert.equal(band({ opp: "LIV", home: true, difficulty: 4, cleanSheet: null, goals: 0.9 }, "FWD"), 5);
  assert.equal(band({ opp: "LIV", home: true, difficulty: 4, cleanSheet: null, goals: null }, "MID"), 4);
  const data: WatchPayload = {
    gameweeks: [15, 16, 17, 18],
    fixtureModel: true,
    players: [
      watch({ id: 1, price: 50, projected: { "15": 2, "16": 2, "17": 2, "18": 20 } }),
      watch({ id: 2, price: 80, position: "MID", projected: { "15": 5, "16": null, "17": 5 } }),
      watch({ id: 3, price: 60 }),
    ],
  };
  assert.deepEqual(watchRows(data, [3, 1, 2], "all", "added", () => null).map((p) => p.id), [3, 1, 2]);
  assert.deepEqual(watchRows(data, [1, 2, 3], "all", "projected", () => null).map((p) => p.id), [2, 1, 3]);
  assert.deepEqual(watchRows(data, [1, 2], "DEF", "price", () => null).map((p) => p.id), [1]);
  assert.deepEqual(watchRows(data, [1, 2, 3], "all", "move", (id) => (id === 3 ? 40 : null)).map((p) => p.id)[0], 3);
  const pool = [{ id: 1, name: "Saka", team: "ARS" }, { id: 2, name: "Salah", team: "LIV" }];
  assert.deepEqual(addCandidates(pool, [1], "sa"), [{ id: 2, name: "Salah", team: "LIV" }]);
  assert.deepEqual(addCandidates(pool, [], "s"), []);
});

const dc = (over: Partial<DefconRow>): DefconRow => ({
  id: 1, name: "A", team: "Arsenal", teamShort: "ARS", position: "DEF", threshold: 10, price: 50, ownership: 5, matches: 10,
  hits: 5, hitRate: 0.5, perMatch: 9, per90: null, minutes: 900, points: 10, recent: [], recentHits: 2, recentMatches: 4, ...over,
});

test("defensive points: filter by position, matches and price; best first", () => {
  const rows = [
    dc({ id: 1, hitRate: 0.5, price: 50 }),
    dc({ id: 2, hitRate: 0.7, price: 65 }),
    dc({ id: 3, hitRate: 0.9, matches: 2 }),
    dc({ id: 4, position: "MID", hitRate: 1 }),
  ];
  assert.deepEqual(defconRows(rows, "DEF", 4, null, "hitRate").map((p) => p.id), [2, 1]);
  assert.deepEqual(defconRows(rows, "DEF", 1, 5.5, "hitRate").map((p) => p.id), [3, 1]);
  assert.deepEqual(defconRows(rows, "DEF", 4, null, "value").map((p) => p.id), [2, 1]);
  assert.equal(defconThreshold(null, "DEF"), 10);
  assert.equal(defconThreshold(null, "MID"), 12);
  assert.equal(hitRatePerMillion({ hitRate: 0.5, price: 50 }), 10);
});

test("compare: best marked only where two or more players have a figure", () => {
  const ps = [{ id: 1 }, { id: 2 }, { id: 3 }] as unknown as DetailedPlayer[];
  const vals = new Map([[1, 4], [2, 6], [3, 6]]);
  assert.deepEqual([...bestIndexes(ps, (p) => vals.get(p.id) ?? null)], [1, 2]);
  assert.deepEqual([...bestIndexes(ps, (p) => vals.get(p.id) ?? null, false)], [0]);
  assert.equal(bestIndexes(ps, (p) => (p.id === 1 ? 3 : null)).size, 0);
});
