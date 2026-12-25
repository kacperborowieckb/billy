import assert from "node:assert/strict";
import { test } from "node:test";

import { withMostWords } from "../src/word-search.ts";

const names = ["My week", "Half marathon", "Week in Łódź", "Garden"];

const found = (search: string) =>
  withMostWords(
    names.map((name) => ({ name })),
    search
  ).map(({ name }) => name);

test("a search keeps the names with the most of its words, in their order", () => {
  assert.deepEqual(found("week"), ["My week", "Week in Łódź"]);
  assert.deepEqual(found("lodz week"), ["Week in Łódź"]);
  assert.deepEqual(found("the page of my garden show"), ["My week", "Garden"]);
  assert.deepEqual(found("maraton"), []);
  assert.deepEqual(found("mara"), ["Half marathon"]);
  assert.deepEqual(found("  "), names);
});
