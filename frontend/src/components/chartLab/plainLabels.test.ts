// Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { describeFormula, formulaTitle, sameFormula } from "./plainLabels.ts";

test("the default ranking reads as goal threat in words", () => {
  assert.equal(formulaTitle("per90(xg + xa)"), "Expected goals + assists per 90");
  assert.equal(formulaTitle("per90(xgi)"), "Expected goals + assists per 90");
});

test("scatter axes read as words, not formulas", () => {
  assert.equal(formulaTitle("per90(xg)"), "Expected goals per 90");
  assert.equal(formulaTitle("per90(xa)"), "Expected assists per 90");
  assert.equal(formulaTitle("per90(btouch)"), "Touches in the box per 90");
});

test("operators become words", () => {
  assert.equal(describeFormula("pts / price"), "points per £m");
  assert.equal(describeFormula("g - xg"), "goals minus expected goals");
  assert.equal(describeFormula("xg * xa"), "expected goals × expected assists");
  assert.equal(describeFormula("per90(g + a)"), "(goals plus assists) per 90");
  assert.equal(describeFormula("max(xg, xa)"), "higher of expected goals and expected assists");
});

test("unknown stats fall back to the server label without its notes", () => {
  assert.equal(describeFormula("newstat", { newstat: "Progressive carries (season)" }), "progressive carries");
});

test("a formula that does not parse is shown as typed", () => {
  assert.equal(describeFormula("xg +"), "xg +");
});

test("formulas match regardless of spacing", () => {
  assert.ok(sameFormula("per90(xg+xa)", "per90(xg + xa)"));
  assert.ok(!sameFormula("per90(xg)", "per90(xa)"));
});
