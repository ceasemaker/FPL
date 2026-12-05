import { test } from "node:test";
import assert from "node:assert/strict";
import { captainSentence, captainShortfalls, liveTotals, resultWords, type Evaluation } from "./modelLab.ts";

const interval = (low: number, high: number) => ({ mean: (low + high) / 2, low, high, weeks: 114 });
const evaluation = (versus: Evaluation["captain"]["versus"]) => ({ captain: { weeks: 114, versus } }) as unknown as Evaluation;

test("a result is read as beat, lost to, or too close to call", () => {
  assert.equal(resultWords(interval(0.4, 2.5)), "Beat it");
  assert.equal(resultWords(interval(-2.5, -0.7)), "Lost to it");
  assert.equal(resultWords(interval(-0.4, 2.1)), "Too close to call");
});

test("the captain sentence names the rules it beat and the one it lost to", () => {
  const ev = evaluation({ elite: interval(-2.5, -0.73), premium: interval(0.42, 2.49), form: interval(0.22, 2.48) });
  assert.equal(
    captainSentence(ev, false),
    "Tested on 114 past gameweeks, our model's captain beat the priciest attacker who started the week before and the player in best form over the last six, but lost to the top-100 managers' captain. It has to beat every rule to pass, so it stays experimental.",
  );
  assert.deepEqual(captainShortfalls(ev), ["elite"]);
});

test("a model that beats this summary's rules but failed the newer test stays experimental", () => {
  const ev = evaluation({ premium: interval(0.4, 2.5) });
  assert.match(captainSentence(ev, false), /has not yet passed the full captain test/);
  assert.match(captainSentence(ev, true), /That passes the test\.$/);
});

test("live totals list each method with a total, most points first", () => {
  const rows = liveTotals({
    model: { label: "Model", points: 40, weeks: 6 },
    most_captained: { label: "Most captained", points: 52, weeks: 6 },
  });
  assert.deepEqual(rows.map((r) => [r.key, r.label, r.points]), [["most_captained", "FPL most captained", 52], ["model", "AeroFPL model", 40]]);
});
