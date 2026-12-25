import assert from "node:assert/strict";
import test from "node:test";
import { foldText, matchesPlayerSearch, nextVisibleCount, PAGE_SIZE, readSearchParam, withSearchParam } from "./playerSearch.ts";

const bruno = { first_name: "Bruno", second_name: "Borges Fernandes", web_name: "B.Fernandes", team: "MUN" };
const odegaard = { first_name: "Martin", second_name: "Ødegaard", web_name: "Ødegaard", team: "ARS" };
const gyokeres = { first_name: "Viktor", second_name: "Gyökeres", web_name: "Gyökeres", team: null };

test("matches what the server search matched: one phrase inside one name field", () => {
  assert.equal(matchesPlayerSearch(bruno, "fernand"), true);
  assert.equal(matchesPlayerSearch(bruno, "BRUNO"), true);
  assert.equal(matchesPlayerSearch(bruno, "borges fern"), true);
  assert.equal(matchesPlayerSearch(bruno, "b.fern"), true);
  assert.equal(matchesPlayerSearch(bruno, "salah"), false);
});

test("also matches a full name, a club, and several words in any order", () => {
  assert.equal(matchesPlayerSearch(bruno, "bruno fernandes"), true);
  assert.equal(matchesPlayerSearch(bruno, "mun"), true);
  assert.equal(matchesPlayerSearch(bruno, "fernandes mun"), true);
  assert.equal(matchesPlayerSearch(bruno, "fernandes ars"), false);
});

test("ignores accents and special letters in both the name and the query", () => {
  assert.equal(matchesPlayerSearch(odegaard, "odegaard"), true);
  assert.equal(matchesPlayerSearch(gyokeres, "gyokeres"), true);
  assert.equal(matchesPlayerSearch(gyokeres, "Gyökeres"), true);
  assert.equal(foldText("Đorđe Müller-Ñ"), "dorde muller-n");
});

test("an empty or blank query matches everyone, including a player with no club", () => {
  assert.equal(matchesPlayerSearch(gyokeres, ""), true);
  assert.equal(matchesPlayerSearch(gyokeres, "   "), true);
});

test("reads ?q= and still honours old ?search= links", () => {
  assert.equal(readSearchParam(new URLSearchParams("q=saka")), "saka");
  assert.equal(readSearchParam(new URLSearchParams("search=saka")), "saka");
  assert.equal(readSearchParam(new URLSearchParams("q=rice&search=saka")), "rice");
  assert.equal(readSearchParam(new URLSearchParams("status=flagged")), "");
});

test("writing the search keeps the other filters and drops the old parameter", () => {
  const next = withSearchParam(new URLSearchParams("status=flagged&search=old"), "saka b");
  assert.equal(next.get("q"), "saka b");
  assert.equal(next.get("status"), "flagged");
  assert.equal(next.has("search"), false);
  const cleared = withSearchParam(new URLSearchParams("status=flagged&q=saka"), "  ");
  assert.equal(cleared.toString(), "status=flagged");
});

test("shows a page more each time and never more than there are", () => {
  assert.equal(nextVisibleCount(PAGE_SIZE, 500), PAGE_SIZE * 2);
  assert.equal(nextVisibleCount(PAGE_SIZE, PAGE_SIZE + 5), PAGE_SIZE + 5);
  assert.equal(nextVisibleCount(PAGE_SIZE, 10), 10);
});
