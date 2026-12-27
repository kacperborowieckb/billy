import { describe, expect, it } from "vitest";

import { personalDataOf } from "../../src/browser/personal-data.ts";

describe(personalDataOf, () => {
  it.each([
    ["password", { type: "password", words: [] }],
    ["password", { words: ["Hasło"] }],
    ["payment", { autocomplete: "cc-number", words: [] }],
    ["payment", { words: ["Numer karty"] }],
    ["name", { words: ["Imię i nazwisko"] }],
    ["name", { words: [undefined, "firstName"] }],
    ["email", { type: "email", words: [] }],
    ["email", { words: ["Your e-mail address"] }],
    ["phone", { autocomplete: "section-a tel-national", words: [] }],
    ["phone", { words: ["Telefon"] }],
    ["address", { autocomplete: "shipping street-address", words: [] }],
    ["address", { words: ["Kod pocztowy"] }],
    ["identity", { words: ["PESEL"] }],
    ["identity", { autocomplete: "bday", words: [] }],
  ])("finds the %s field %j", (kind, traits) => {
    expect(personalDataOf(traits)).toBe(kind);
  });

  it.each([
    { words: ["Highest price", "max-price"] },
    { words: ["Restaurant name"] },
    { words: ["City"], autocomplete: "off" },
    { words: ["Hotel"] },
    { type: "search", words: ["Address or place"] },
    { type: "date", words: ["Check-in"] },
    { words: ["Address or place", "q"] },
  ])("does not count %j as personal data", (traits) => {
    expect(personalDataOf(traits)).toBeUndefined();
  });

  it("counts an email field also in a search form", () => {
    expect(personalDataOf({ type: "search", words: ["Your email"] })).toBe(
      "email"
    );
  });
});
