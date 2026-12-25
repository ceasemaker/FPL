import assert from "node:assert/strict";
import { test } from "node:test";
import { FetchError, canRetry, errorMessage, fetchJson } from "./fetchJson.ts";
import { loadState, pointsView } from "./loadState.ts";

const answer = (body: string, status: number, type = "application/json") =>
  (async () => new Response(body, { status, headers: { "content-type": type } })) as typeof fetch;
const HTML_502 = "<html><body><h1>502 Bad Gateway</h1></body></html>";

async function failure(run: Promise<unknown>): Promise<FetchError> {
  try { await run; } catch (e) { assert.ok(e instanceof FetchError, `expected a FetchError, got ${e}`); return e; }
  throw new Error("expected the load to fail");
}

test("a good answer returns the parsed body", async () => {
  const body = await fetchJson<{ clubs: number[] }>("/api/teams/", undefined, { fetchImpl: answer('{"clubs":[1,2]}', 200) });
  assert.deepEqual(body, { clubs: [1, 2] });
});

test("a 4xx with the API's own sentence shows that sentence and is not retried", async () => {
  const e = await failure(fetchJson("/x", undefined, { fetchImpl: answer('{"error":"manager_id must be numeric."}', 400) }));
  assert.equal(e.kind, "rejected");
  assert.equal(e.message, "manager_id must be numeric.");
  assert.equal(canRetry(e), false);
});

test("a 404 is told apart from a failure, and the caller's wording wins", async () => {
  const e = await failure(fetchJson("/x", undefined, { fetchImpl: answer('{"error":"Player not found"}', 404), notFound: "We couldn't find that player." }));
  assert.equal(e.kind, "not-found");
  assert.equal(e.status, 404);
  assert.equal(e.message, "We couldn't find that player.");
  assert.equal(canRetry(e), false);
});

test("a 404 without the caller's wording never shows the server's text", async () => {
  const e = await failure(fetchJson("/x", undefined, { fetchImpl: answer('{"error":"Decision artifact is missing: dashboard.json"}', 404), what: "The player model" }));
  assert.equal(e.message, "The player model couldn't be found.");
});

test("a rate limit or timeout can be retried", async () => {
  for (const status of [408, 429]) {
    const e = await failure(fetchJson("/x", undefined, { fetchImpl: answer('{"error":"Too many requests"}', status), what: "Fixtures" }));
    assert.equal(e.kind, "server");
    assert.equal(canRetry(e), true);
  }
});

test("a 502 HTML page gives a plain sentence, never a JSON parse error", async () => {
  const e = await failure(fetchJson("/x", undefined, { fetchImpl: answer(HTML_502, 502, "text/html"), what: "Fixtures" }));
  assert.equal(e.kind, "server");
  assert.equal(e.message, "Fixtures couldn't be loaded just now. Try again in a minute.");
  assert.doesNotMatch(e.message, /token|JSON|</i);
  assert.equal(canRetry(e), true);
});

test("a 500 never shows the server's raw exception text", async () => {
  const e = await failure(fetchJson("/x", undefined, { fetchImpl: answer('{"error":"KeyError: \'elements\'"}', 500), what: "Fixtures" }));
  assert.equal(e.kind, "server");
  assert.doesNotMatch(e.message, /KeyError/);
});

test("a 200 that is not JSON is a failure, not data", async () => {
  const e = await failure(fetchJson("/x", undefined, { fetchImpl: answer(HTML_502, 200, "text/html"), what: "The clubs" }));
  assert.equal(e.kind, "bad-response");
  assert.doesNotMatch(e.message, /token|</i);
});

test("a dropped connection and being offline are told apart", async () => {
  const down = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
  const network = await failure(fetchJson("/x", undefined, { fetchImpl: down, isOnline: () => true }));
  assert.equal(network.kind, "network");
  assert.doesNotMatch(network.message, /Failed to fetch/);
  const offline = await failure(fetchJson("/x", undefined, { fetchImpl: down, isOnline: () => false }));
  assert.equal(offline.kind, "offline");
  assert.match(offline.message, /offline/);
  assert.equal(canRetry(offline), true);
});

test("a cancelled request stays an AbortError so callers can ignore it", async () => {
  const aborted = (async () => { throw new DOMException("The operation was aborted.", "AbortError"); }) as typeof fetch;
  await assert.rejects(fetchJson("/x", undefined, { fetchImpl: aborted }), (e: Error) => e.name === "AbortError" && !(e instanceof FetchError));
});

test("errorMessage never passes on a technical message", () => {
  assert.equal(errorMessage(new SyntaxError("Unexpected token '<'"), "The clubs"), "The clubs couldn't be loaded just now. Try again in a minute.");
  assert.equal(errorMessage(new FetchError("offline", "You appear to be offline.")), "You appear to be offline.");
});

test("loadState: a failure is never reported as empty", () => {
  assert.equal(loadState({ loading: false, failed: true, count: 0 }), "failed");
  assert.equal(loadState({ loading: false, failed: true, count: null }), "failed");
  assert.equal(loadState({ loading: true, failed: false, count: null }), "loading");
  assert.equal(loadState({ loading: false, failed: false, count: null }), "loading");
  assert.equal(loadState({ loading: false, failed: false, count: 0 }), "empty");
  assert.equal(loadState({ loading: false, failed: false, count: 3 }), "ready");
});

test("pointsView: points that did not load are unavailable, not zero", () => {
  assert.deepEqual(pointsView("failed", undefined, 2), { kind: "unavailable" });
  assert.deepEqual(pointsView("ready", undefined, 1), { kind: "unavailable" });
  assert.deepEqual(pointsView("loading", undefined, 1), { kind: "loading" });
  assert.deepEqual(pointsView("ready", 0, 1), { kind: "points", base: 0, total: 0 });
  assert.deepEqual(pointsView("ready", 7, 2), { kind: "points", base: 7, total: 14 });
});
