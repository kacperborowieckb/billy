import { describe, expect, it } from "vitest";

import {
  holdsPrivateText,
  privateWordsIn,
} from "../../src/goal-work/private-query-words.ts";

const known = {
  privateWords: ["Anna Kowalska", "Lipowa 12"],
  knownText: "Run with Anna Kowalska, Lipowa 12, member card 482913.",
};

describe("a query of a goal job", () => {
  it.each([
    "runs for ana@example.com",
    "call +48 601 222 333",
    "run with anna kowalska",
    "parking near Lipowa 12",
    "card 482913",
  ])("is refused: %s", (query) => {
    expect(holdsPrivateText(query, known)).toBe(true);
  });

  it.each(["events 2027-05-02", "marathon winners 1999 2004"])(
    "is sent: %s",
    (query) => {
      expect(holdsPrivateText(query, known)).toBe(false);
    }
  );

  it("is checked only against private words that the goal holds", () => {
    expect(
      privateWordsIn(["Anna Kowalska", "run club"], known.knownText)
    ).toEqual(["Anna Kowalska"]);
  });
});
