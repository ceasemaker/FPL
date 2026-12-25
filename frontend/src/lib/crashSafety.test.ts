import assert from "node:assert/strict";
import { test } from "node:test";
import { RELOAD_KEY, RELOAD_WINDOW_MS, claimAutoReload, crashProperties, isChunkLoadError } from "./crashSafety.ts";

const memoryStore = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
};

test("a failed page download is recognised in each browser's wording", () => {
  assert.equal(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://aerofpl.net/assets/MatchesPage-abc123.js")), true);
  assert.equal(isChunkLoadError(new TypeError("error loading dynamically imported module")), true);
  assert.equal(isChunkLoadError(new TypeError("Importing a module script failed.")), true);
  assert.equal(isChunkLoadError(new Error("Unable to preload CSS for /assets/MatchesPage-abc.css")), true);
  assert.equal(isChunkLoadError(Object.assign(new Error("x"), { name: "ChunkLoadError" })), true);
});

test("an ordinary crash is not mistaken for a failed download", () => {
  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'map')")), false);
  assert.equal(isChunkLoadError(new TypeError("Failed to fetch")), false);
  assert.equal(isChunkLoadError(null), false);
  assert.equal(isChunkLoadError("Failed to fetch dynamically imported module"), false);
});

test("only one automatic reload is allowed until the window has passed", () => {
  const store = memoryStore();
  const t0 = 1_800_000_000_000;
  assert.equal(claimAutoReload(store, t0), true);
  assert.equal(claimAutoReload(store, t0 + 1_000), false, "a second failure straight after the reload must not reload again");
  assert.equal(claimAutoReload(store, t0 + RELOAD_WINDOW_MS - 1), false);
  assert.equal(claimAutoReload(store, t0 + RELOAD_WINDOW_MS + 1), true, "a later deploy can be recovered from again");
});

test("no automatic reload when the attempt can't be recorded", () => {
  assert.equal(claimAutoReload(null, 1), false);
  const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(claimAutoReload(throwing, 1_800_000_000_000), false);
  const forgetful = { getItem: () => null, setItem: () => undefined };
  assert.equal(claimAutoReload(forgetful, 1_800_000_000_000), false, "a store that drops the write would loop");
  const future = memoryStore();
  future.setItem(RELOAD_KEY, String(2_000_000_000_000));
  assert.equal(claimAutoReload(future, 1_800_000_000_000), false, "a clock that moved backwards must not unlock a reload");
});

test("a crash report carries the page kind and error type, and nothing personal", () => {
  const error = new TypeError("Cannot read 'picks' for manager 4471233 at /analyse?manager=4471233");
  assert.deepEqual(crashProperties(error, "/players/318/report"), { path: "/players/:id/report", error_name: "TypeError", chunk_load: false });
  assert.deepEqual(crashProperties(error, "/analyse?manager=4471233"), { path: "/analyse", error_name: "TypeError", chunk_load: false });
  assert.equal(crashProperties(error, "/teams/t43").path, "/teams/:id");
  assert.equal(crashProperties(error, "/").path, "/");
  assert.doesNotMatch(JSON.stringify(crashProperties(error, "/matches/abc123def?x=4471233")), /4471233|abc123def|picks/);
});

test("an odd error name is not passed through", () => {
  assert.equal(crashProperties("just a string", "/").error_name, "UnknownError");
  assert.equal(crashProperties({ name: "manager 4471233 failed" }, "/").error_name, "UnknownError");
  assert.equal(crashProperties(new TypeError("Failed to fetch dynamically imported module"), "/matches").chunk_load, true);
});
