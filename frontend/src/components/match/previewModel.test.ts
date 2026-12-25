import assert from "node:assert/strict";
import { test } from "node:test";
import { shownLikelyXI, shownTeamNews, xiBasis, xiLines } from "./previewModel.ts";

const p = (name: string, position: string) => ({ fplId: 1, name, position, starts: 3, status: null, chance: null });

test("the XI is laid out from the back and skips an empty line", () => {
  const lines = xiLines([p("Striker", "FWD"), p("Keeper", "GK"), p("Back", "DEF"), p("Other back", "DEF")]);
  assert.deepEqual(lines.map((l) => [l.code, l.players.map((x) => x.name)]),
    [["GK", ["Keeper"]], ["DEF", ["Back", "Other back"]], ["FWD", ["Striker"]]]);
});

test("the label counts the games the estimate really used", () => {
  assert.equal(xiBasis({ games: 5, players: [] }), "Estimated from the last five league games, not a confirmed team.");
  assert.equal(xiBasis({ games: 3, players: [] }), "Estimated from the last three league games, not a confirmed team.");
});

test("the estimated XI gives way to confirmed line-ups, and to a game that is on or over", () => {
  const likelyXI = { home: { games: 5, players: [p("Keeper", "GK")] }, away: null };
  const teamNews = { home: { players: [], updated: null }, away: null };
  assert.equal(shownLikelyXI({ status: "upcoming", likelyXI }), likelyXI);
  assert.equal(shownLikelyXI({ status: "upcoming", lineupsConfirmed: true, likelyXI }), null);
  assert.equal(shownLikelyXI({ status: "live", likelyXI }), null);
  assert.equal(shownLikelyXI({ status: "finished", likelyXI }), null);
  assert.equal(shownLikelyXI({ status: "upcoming" }), null);
  // Team news stays beside confirmed line-ups until kick-off.
  assert.equal(shownTeamNews({ status: "upcoming", teamNews }), teamNews);
  assert.equal(shownTeamNews({ status: "live", teamNews }), null);
});
