import { test } from "node:test";
import assert from "node:assert/strict";
import { editionGameweek, isLive, playedGameweek } from "./editionGameweek.ts";

// Saturday 5 December 2026, 14:00 UTC: GW14 under way, GW15 deadline next Saturday.
const now = Date.parse("2026-12-05T14:00:00Z");
const next = { gameweek: 15, time: "2026-12-12T13:30:00Z" };
const fixture = (kickoff: string, started = false, finished = false) => ({ kickoff_time: kickoff, started, finished });

test("the played gameweek is the one before the next deadline", () => {
  assert.equal(playedGameweek(next, now), 14);
  assert.equal(playedGameweek({ gameweek: 15, time: "2026-12-05T11:00:00Z" }, now), 15);
  assert.equal(playedGameweek(null, now), null);
});

test("live while a match is under way or still to come today", () => {
  assert.equal(isLive([fixture("2026-12-05T12:30:00Z", true)], now), true);
  assert.equal(isLive([fixture("2026-12-05T17:30:00Z")], now), true);
  assert.equal(isLive([fixture("2026-12-05T12:30:00Z", true, true), fixture("2026-12-06T14:00:00Z")], now), false);
});

test("the edition names the live gameweek, then the next once it has finished", () => {
  assert.deepEqual(editionGameweek(next, [fixture("2026-12-05T17:30:00Z")], now), { gameweek: 14, live: true });
  assert.deepEqual(editionGameweek(next, [fixture("2026-12-01T19:30:00Z", true, true)], now), { gameweek: 15, live: false });
});

test("unknown while fixtures load; not live if they failed", () => {
  assert.equal(editionGameweek(next, undefined, now), null);
  assert.deepEqual(editionGameweek(next, null, now), { gameweek: 15, live: false });
  assert.equal(editionGameweek(null, [], now), null);
});
