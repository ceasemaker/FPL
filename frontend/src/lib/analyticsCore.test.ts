// Run with `npm test`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { createDebouncer, createEventQueue, isBlockedKey, isBot, scrubProps, scrubUrlProps, scrubUrlText, type CleanProps } from "./analyticsCore.ts";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

test("real browsers are not bots", () => {
  assert.equal(isBot(CHROME), false);
  assert.equal(isBot(IPHONE, false), false);
});

test("crawlers and automated browsers are bots", () => {
  assert.equal(isBot("Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)"), true);
  assert.equal(isBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), true);
  assert.equal(isBot("Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/131.0.0.0 Safari/537.36"), true);
  assert.equal(isBot("python-requests/2.32"), true);
  assert.equal(isBot(CHROME, true), true, "navigator.webdriver marks an automated browser");
  assert.equal(isBot(undefined), false);
});

test("properties that identify someone or hold typed text are dropped", () => {
  const clean = scrubProps({
    manager_id: 123456, managerId: "123456", league_id: 99, id: 5, ids: "1,2",
    team_name: "Salah Bros", name: "x", email: "a@b.c", query: "salah", search: "haaland", searchText: "saka",
    sync_code: "ABCD", url: "https://aerofpl.net/x",
    manager: "123456", entry: 123456, team: "Salah Bros", league: 314, favourite_team: "Arsenal",
    player_count: 3,
  });
  assert.deepEqual(clean, { player_count: 3 });
});

test("counts, sizes, booleans and short options are kept", () => {
  const props = { query_length: 5, player_count: 2, id_count: 4, league_count: 3, on: true, chip: "wildcard", risk_profile: "balanced", horizon: 3, from: "watchlist" };
  assert.deepEqual(scrubProps(props), props);
  assert.equal(isBlockedKey("query_length", 5), false);
  assert.deepEqual(scrubProps({ team_name_size: "Salah Bros", search_text_length: "haaland", query_length: "5" }), undefined, "the count exemption is for numbers only");
  assert.equal(isBlockedKey("query"), true);
  assert.equal(isBlockedKey("valid"), false, "'id' inside another word is not an id");
});

test("values that are not short plain values are dropped", () => {
  const clean = scrubProps({
    reason: "x".repeat(81), contact: "me@example.com", list: [1, 2], nested: { a: 1 }, nothing: null, missing: undefined, bad: Number.NaN, ok: "scatter",
  });
  assert.deepEqual(clean, { ok: "scatter" });
  assert.equal(scrubProps({ manager_id: 1 }), undefined, "nothing left means no properties at all");
  assert.equal(scrubProps(undefined), undefined);
});

test("manager ids and typed searches are blanked in page addresses, the rest is kept", () => {
  assert.equal(scrubUrlText("https://aerofpl.net/decision-lab?mode=decisions&manager_id=123456"), "https://aerofpl.net/decision-lab?mode=decisions&manager_id=removed");
  assert.equal(scrubUrlText("https://aerofpl.net/analyse?manager=987654#top"), "https://aerofpl.net/analyse?manager=removed#top");
  assert.equal(scrubUrlText("?search=mo%20salah&status=flagged"), "?search=removed&status=flagged");
  assert.equal(scrubUrlText("https://aerofpl.net/compare?ids=311,402"), "https://aerofpl.net/compare?ids=311,402", "player ids are public footballers, not people using the site");
  assert.equal(scrubUrlText("https://aerofpl.net/fixtures?view=runs&basis=model"), "https://aerofpl.net/fixtures?view=runs&basis=model");
  const props: Record<string, unknown> = {
    "[Amplitude] Page Location": "https://aerofpl.net/players?search=haaland",
    "[Amplitude] Page Path": "/players",
    "[Amplitude] Page Counter": 3,
  };
  scrubUrlProps(props);
  assert.deepEqual(props, {
    "[Amplitude] Page Location": "https://aerofpl.net/players?search=removed",
    "[Amplitude] Page Path": "/players",
    "[Amplitude] Page Counter": 3,
  });
  assert.doesNotThrow(() => scrubUrlProps(undefined));
  assert.equal(scrubUrlText("https://aerofpl.net/players?q=mo%20salah&status=flagged"), "https://aerofpl.net/players?q=removed&status=flagged", "the Players search lives in ?q=");
});

test("failed-request addresses: ids in the path and a query with no leading ? are blanked", () => {
  assert.equal(scrubUrlText("manager_id=123456&risk_profile=balanced"), "manager_id=removed&risk_profile=balanced");
  assert.equal(scrubUrlText("https://aerofpl.net/api/fpl/entry/123456/history/"), "https://aerofpl.net/api/fpl/entry/removed/history/");
  assert.equal(scrubUrlText("https://aerofpl.net/api/planner/123456/leagues/"), "https://aerofpl.net/api/planner/removed/leagues/");
  assert.equal(scrubUrlText("/api/planner/league/314/"), "/api/planner/league/removed/");
  assert.equal(scrubUrlText("/api/planner/sync/abcd-efgh/"), "/api/planner/sync/removed/");
  assert.equal(scrubUrlText("/api/rate-my-team/123456/"), "/api/rate-my-team/removed/");
  assert.equal(scrubUrlText("https://aerofpl.net/api/players/311/gameweeks/"), "https://aerofpl.net/api/players/311/gameweeks/", "footballer ids are public");
  assert.equal(scrubUrlText("https://aerofpl.net/planner"), "https://aerofpl.net/planner");
});

test("the crash event keeps its properties through the guard", () => {
  const crash = { path: "/players/:id/report", error_name: "TypeError", chunk_load: false };
  assert.deepEqual(scrubProps(crash), crash);
  assert.equal(scrubProps({ team_name: "Salah Bros" }), undefined, "other names are still dropped");
});

test("addresses nested inside profile updates ($set, $setOnce) are cleaned too", () => {
  const profile = {
    $set: { referrer: "https://aerofpl.net/analyse?manager=987654", referring_domain: "aerofpl.net" },
    $setOnce: { initial_referrer: "https://aerofpl.net/players?q=haaland", initial_utm_source: "EMPTY" },
    $unset: { utm_campaign: "-" },
  };
  scrubUrlProps(profile);
  assert.deepEqual(profile, {
    $set: { referrer: "https://aerofpl.net/analyse?manager=removed", referring_domain: "aerofpl.net" },
    $setOnce: { initial_referrer: "https://aerofpl.net/players?q=removed", initial_utm_source: "EMPTY" },
    $unset: { utm_campaign: "-" },
  });
});

test("events fired before the SDK loads are held, then sent in order with their own time", () => {
  let clock = 1000;
  const queue = createEventQueue(100, () => clock);
  const sent: Array<[string, CleanProps | undefined, number]> = [];
  queue.track("First", { manager_id: 7, player_count: 2 });
  clock = 2000;
  queue.track("Second");
  assert.equal(sent.length, 0);
  assert.equal(queue.pending(), 2);
  clock = 5000;
  queue.attach((name, props, time) => sent.push([name, props, time]));
  assert.deepEqual(sent, [["First", { player_count: 2 }, 1000], ["Second", undefined, 2000]]);
  assert.equal(queue.pending(), 0);
  queue.track("Third", { on: true });
  assert.deepEqual(sent[2], ["Third", { on: true }, 5000]);
});

test("a sender that throws never breaks the caller, and later events still go out", () => {
  const queue = createEventQueue();
  const sent: string[] = [];
  queue.track("Queued");
  queue.attach((name) => { if (name !== "Fine") throw new Error("SDK blew up"); sent.push(name); });
  assert.doesNotThrow(() => queue.track("Boom"));
  queue.track("Fine");
  assert.deepEqual(sent, ["Fine"]);
});

test("a switched-off queue sends nothing, even if a sender turns up later", () => {
  const queue = createEventQueue();
  const sent: string[] = [];
  queue.track("Before");
  queue.disable();
  queue.track("After");
  queue.attach((name) => sent.push(name));
  queue.track("Later");
  assert.deepEqual(sent, []);
  assert.equal(queue.pending(), 0);
});

test("the waiting list is capped so it cannot grow without limit", () => {
  const queue = createEventQueue(3);
  for (let i = 0; i < 10; i += 1) queue.track(`Event ${i}`);
  assert.equal(queue.pending(), 3);
});

test("a burst of calls sends one event with the last properties", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const fired: Array<[string, unknown]> = [];
    const debounced = createDebouncer((name, props) => fired.push([name, props]));
    debounced("Player Search Used", { query_length: 1 });
    mock.timers.tick(300);
    debounced("Player Search Used", { query_length: 3 });
    debounced("Fixtures Filter Changed", { filter: "view" });
    mock.timers.tick(799);
    assert.deepEqual(fired, []);
    mock.timers.tick(1);
    assert.deepEqual(fired, [["Player Search Used", { query_length: 3 }], ["Fixtures Filter Changed", { filter: "view" }]]);
    mock.timers.tick(5000);
    assert.equal(fired.length, 2);
  } finally {
    mock.timers.reset();
  }
});

test("emptying the box cancels the waiting event", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const fired: unknown[] = [];
    const debounced = createDebouncer((name, props) => fired.push([name, props]));
    debounced("Player Search Used", { query_length: 3 });
    mock.timers.tick(100);
    debounced("Player Search Used", null);
    mock.timers.tick(5000);
    assert.deepEqual(fired, []);
  } finally {
    mock.timers.reset();
  }
});

test("two search boxes sending the same event do not cancel each other", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const fired: unknown[] = [];
    const debounced = createDebouncer((name, props) => fired.push([name, props]));
    debounced("Price Monitor Search Used", { query_length: 4, panel: "transfer_pulse" }, "pulse");
    mock.timers.tick(200);
    debounced("Price Monitor Search Used", { query_length: 2, panel: "track_players" }, "tracked");
    mock.timers.tick(5000);
    assert.deepEqual(fired, [
      ["Price Monitor Search Used", { query_length: 4, panel: "transfer_pulse" }],
      ["Price Monitor Search Used", { query_length: 2, panel: "track_players" }],
    ]);
  } finally {
    mock.timers.reset();
  }
});
