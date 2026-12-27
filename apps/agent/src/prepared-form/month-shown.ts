import { plainWordsOf } from "../browser/plain-words.ts";

const namesOfMonths: Readonly<Record<string, readonly string[]>> = {
  January: ["january", "styczen", "stycznia", "januar"],
  February: ["february", "luty", "lutego", "februar"],
  March: ["march", "marzec", "marca", "marz"],
  April: ["april", "kwiecien", "kwietnia"],
  May: ["may", "maj", "maja", "mai"],
  June: ["june", "czerwiec", "czerwca", "juni"],
  July: ["july", "lipiec", "lipca", "juli"],
  August: ["august", "sierpien", "sierpnia"],
  September: ["september", "wrzesien", "wrzesnia"],
  October: ["october", "pazdziernik", "pazdziernika", "oktober"],
  November: ["november", "listopad", "listopada"],
  December: ["december", "grudzien", "grudnia", "dezember"],
};

const monthOfName = new Map(
  Object.entries(namesOfMonths).flatMap(([month, names]) =>
    names.map((name) => [name, month] as const)
  )
);

const monthPattern = new RegExp(
  `\\b(?<name>${[...monthOfName.keys()].join("|")})\\b(?: (?<year>20\\d\\d)\\b)?`,
  "gu"
);

export const monthShownIn = (text: string): string | undefined => {
  const found = [...plainWordsOf(text).matchAll(monthPattern)].map(
    ({ groups }) => ({
      month: monthOfName.get(groups?.["name"] ?? ""),
      year: groups?.["year"],
    })
  );
  const months = new Set(found.map(({ month }) => month));
  const years = new Set(
    found.map(({ year }) => year).filter((year) => year !== undefined)
  );
  const [month] = months;
  const [year] = years;
  if (month === undefined || months.size > 1 || years.size > 1) {
    return undefined;
  }
  return year === undefined ? month : `${month} ${year}`;
};

export const isBareDay = (name: string) =>
  /^\s*(?:[12]?\d|3[01])\s*$/u.test(name);
