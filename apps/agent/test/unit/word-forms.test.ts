import { describe, expect, it } from "vitest";

import { indexedWordsOf, wordFormsOf } from "../../src/notes/word-forms.ts";

describe("the forms of a word", () => {
  it.each([
    ["pet", "pets"],
    ["policy", "policies"],
    ["leases", "lease"],
    ["renting", "rented"],
    ["stop", "stopped"],
    ["umowa", "umowie"],
    ["umowami", "umów"],
    ["najem", "najmu"],
    ["wypowiedzenie", "wypowiedzenia"],
    ["zwierzę", "zwierzęta"],
    ["lodówka", "lodówce"],
    ["lodówek", "lodówki"],
    ["rachunek", "rachunku"],
    ["projekt", "projekcie"],
    ["problemy", "problem"],
    ["samochodzie", "samochód"],
    ["domowy", "domowego"],
    ["płacić", "płaciłem"],
    ["kupować", "kupuje"],
    ["wypowiedzieć", "wypowiedział"],
    ["hasło", "haseł"],
  ])("join %s and %s", (first, second) => {
    expect(wordFormsOf(first)).toEqual(
      expect.arrayContaining([...indexedWordsOf(second)])
    );
    expect(wordFormsOf(second)).toEqual(
      expect.arrayContaining([...indexedWordsOf(first)])
    );
  });

  it("keep a number and a word of another script as they are", () => {
    expect(wordFormsOf("2026")).toEqual(["2026"]);
    expect(wordFormsOf("чай")).toEqual(["чай"]);
  });
});
