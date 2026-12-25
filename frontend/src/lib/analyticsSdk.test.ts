// Run with `npm test`. This runs the REAL Amplitude SDK from node_modules,
// started exactly as the site starts it (startSdk), inside a pretend browser
// whose network is a recorder (sdkHarness.ts). It proves what leaves the
// browser: nothing here is a mock of our own code.
import assert from "node:assert/strict";
import { test } from "node:test";

import { startSdk } from "./analyticsCore.ts";
import { assertNothingPrivateLeft, goTo, pretendBrowser, realSdk, REFERRER, sent } from "./sdkHarness.ts";

test("the real SDK never sends a manager id or search text in its own first events", async () => {
  pretendBrowser(REFERRER);
  const amplitude = realSdk();

  await startSdk(amplitude, "test-key-not-a-real-project").promise;
  await amplitude.flush().promise;

  const pageView = sent.find((e) => e.event_type === "[Amplitude] Page Viewed");
  assert.ok(pageView, `the SDK sent a first page view (got: ${sent.map((e) => e.event_type).join(", ") || "nothing"})`);
  assert.equal(pageView.event_properties["[Amplitude] Page Location"], "https://aerofpl.net/decision-lab?mode=decisions&manager_id=removed&q=removed");
  assert.equal(pageView.event_properties["[Amplitude] Page Path"], "/decision-lab", "the page itself is still recorded");

  // The SDK's attribution plugin adds the referring page to events AFTER they
  // are created (this is the case an early "enrichment" scrubber misses).
  const sessionStart = sent.find((e) => e.event_type === "session_start");
  assert.ok(sessionStart, "the SDK sent a session start");
  assert.equal(sessionStart.event_properties.referrer, "https://aerofpl.net/analyse?manager=removed");
  assert.equal(pageView.event_properties.referrer, "https://aerofpl.net/analyse?manager=removed");
  assert.equal(pageView.event_properties.referring_domain, "aerofpl.net", "attribution is still on");

  // Moving to another page inside the app (no reload) still records a page
  // view, and the SDK attaches the page it came from: both are cleaned.
  goTo("https://aerofpl.net/players?q=haaland&status=flagged");
  (globalThis as any).history.pushState({}, "", "/players?q=haaland&status=flagged");
  await new Promise((done) => setTimeout(done, 50));
  await amplitude.flush().promise;
  const second = sent.filter((e) => e.event_type === "[Amplitude] Page Viewed")[1];
  assert.ok(second, "a route change inside the app sends a page view");
  assert.equal(second.event_properties["[Amplitude] Page Location"], "https://aerofpl.net/players?q=removed&status=flagged");

  // Belt and braces: nothing private anywhere in anything that was sent.
  assert.equal(assertNothingPrivateLeft(), null, "a private value left the browser");
});
