// Run with `npm test`. This runs the REAL Amplitude SDK from node_modules,
// started exactly as the site starts it (startSdk), inside a pretend browser
// whose network is a recorder (sdkHarness.ts). It proves what leaves the
// browser: nothing here is a mock of our own code.
import assert from "node:assert/strict";
import { test } from "node:test";

import { startSdk } from "./analyticsCore.ts";
import { assertNothingPrivateLeft, pretendBrowser, realSdk, sent } from "./sdkHarness.ts";

test("the referring page stored on the visitor's profile is cleaned too", async () => {
  // Arriving from another of our hosts: the SDK treats that as a new source and
  // writes the referrer to the profile with $set and $setOnce.
  pretendBrowser("https://fpl-pulse-web.onrender.com/analyse?manager=987654&q=salah");
  const amplitude = realSdk();

  await startSdk(amplitude, "another-test-key-not-a-real-project").promise;
  await amplitude.flush().promise;

  const identify = sent.find((e) => e.event_type === "$identify");
  assert.ok(identify, `the SDK sent the visitor's source (got: ${sent.map((e) => e.event_type).join(", ") || "nothing"})`);
  assert.equal(identify.user_properties.$set.referrer, "https://fpl-pulse-web.onrender.com/analyse?manager=removed&q=removed");
  assert.equal(identify.user_properties.$setOnce.initial_referrer, "https://fpl-pulse-web.onrender.com/analyse?manager=removed&q=removed");
  assert.equal(identify.user_properties.$set.referring_domain, "fpl-pulse-web.onrender.com", "attribution is still on");

  assert.equal(assertNothingPrivateLeft(), null, "a private value left the browser");
});
