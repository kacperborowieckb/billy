import { describe, expect, it } from "vitest";

import { wordFormsOf } from "../../src/notes/word-forms.ts";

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
    const [foldedFirst] = wordFormsOf(first);
    const [foldedSecond] = wordFormsOf(second);

    expect(wordFormsOf(first)).toContain(foldedSecond);
    expect(wordFormsOf(second)).toContain(foldedFirst);
  });

  it("keep a number and a word of another script as they are", () => {
    expect(wordFormsOf("2026")).toEqual(["2026"]);
    expect(wordFormsOf("ключ")).toEqual(["ключ"]);
  });
});
