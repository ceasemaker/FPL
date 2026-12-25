// Run with `npm test` (Node's built-in runner; no extra dependencies).
import assert from "node:assert/strict";
import { test } from "node:test";
import { apiErrorMessage } from "./apiError.ts";

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("shows the API's own explanation", async () => {
  assert.equal(await apiErrorMessage(json({ error: "FPL is busy right now, try again shortly." }, 503), "Something went wrong."), "FPL is busy right now, try again shortly.");
});

test("falls back when the body is an HTML error page", async () => {
  assert.equal(await apiErrorMessage(new Response("<html>Bad gateway</html>", { status: 502 }), "Something went wrong."), "Something went wrong.");
});

test("falls back when there is no usable message", async () => {
  assert.equal(await apiErrorMessage(json({ error: "" }, 500), "Something went wrong."), "Something went wrong.");
  assert.equal(await apiErrorMessage(json({ detail: 3 }, 500), "Something went wrong."), "Something went wrong.");
});
