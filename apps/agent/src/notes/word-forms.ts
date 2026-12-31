interface Inflection {
  readonly endings: readonly string[];
  readonly shortestStem: number;
}

const shortestInflectedWord = 3;

const noEnding = "";

const inflection = (...endings: readonly string[]): Inflection => ({
  endings,
  shortestStem: shortestInflectedWord,
});

const inflectionAfter = (
  consonant: string,
  endings: readonly string[],
  irregularEndings: readonly string[] = []
): Inflection => ({
  endings: [
    ...endings.map((ending) => `${consonant}${ending}`),
    ...irregularEndings,
  ],
  shortestStem: shortestInflectedWord - consonant.length,
});

const consonantsThatDouble = [..."bdglmnprt"];

const englishInflections: readonly Inflection[] = [
  inflection(noEnding, "s", "es", "ed", "ing"),
  inflection("e", "es", "ed", "ing"),
  inflection("y", "ies", "ied", "ying"),
  ...consonantsThatDouble.map((consonant) =>
    inflectionAfter(consonant, [
      noEnding,
      "s",
      `${consonant}ed`,
      `${consonant}ing`,
    ])
  ),
];

const polishNounEndings = [
  noEnding,
  ..."a e i y o u ie em om ow owi ami ach".split(" "),
];

const softPolishNounEndings = [
  noEnding,
  ..."i ia ie iu ii io iem iom iow iami iach".split(" "),
];

const otherPolishEndings = [
  "e ecia eciu eta at etom etami etach",
  "y a e o ego emu ym ej ych ymi",
  "i a ia ie iego iemu im iej ich imi",
  "ac am asz amy acie aja ał ała ało ali ały ałem ałam any ana ane",
  "ic i e ie a isz imy icie ił iła iło ili iły iłem iłam ony ona one",
  "iec iał iała iało ieli iały iałem iałam iany iana iane",
  "owac uje ujesz ujemy uja ował owała owali owały owany owana owane",
];

const irregularPolishEndingsAfter = {
  k: ["ce", "ek", "iem"],
  g: ["dze", "iem"],
  t: ["cie"],
  d: ["dzie"],
  r: ["rze"],
  ł: ["le", "eł"],
  m: ["em"],
};

const polishInflections: readonly Inflection[] = [
  inflection(...polishNounEndings),
  inflection(...softPolishNounEndings),
  ...otherPolishEndings.map((endings) => inflection(...endings.split(" "))),
  ...Object.entries(irregularPolishEndingsAfter).map(([consonant, irregular]) =>
    inflectionAfter(consonant, polishNounEndings, irregular)
  ),
];

const inflections = [...englishInflections, ...polishInflections];

const foldedAsInIndex = (text: string) =>
  text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase();

export const wordsIn = (text: string): readonly string[] =>
  text.match(/[\p{L}\p{N}]+/gu) ?? [];

export const indexedWordsOf = (text: string) => wordsIn(foldedAsInIndex(text));

const inflectedWord = /^[a-zł]+$/u;

export const wordFormsOf = (word: string): readonly string[] => {
  const folded = foldedAsInIndex(word);
  if (!inflectedWord.test(folded)) {
    return [word];
  }
  const forms = inflections.flatMap(({ endings, shortestStem }) =>
    endings
      .filter(
        (ending) =>
          folded.endsWith(ending) &&
          folded.length - ending.length >= shortestStem
      )
      .flatMap((ending) => {
        const stem = folded.slice(0, folded.length - ending.length);
        return endings.map((other) => `${stem}${other}`);
      })
  );
  return [...new Set([word, folded, ...forms])];
};
