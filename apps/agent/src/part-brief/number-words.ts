const digitWords = [
  "zero oh one two three four five six seven eight nine",
  "zero jeden jedna jedno dwa dwie trzy cztery piec szesc siedem osiem dziewiec",
  "null eins ein zwei zwo drei vier funf sechs sieben acht neun",
  "cero uno una dos tres cuatro cinco seis siete ocho nueve",
  "nula jeden jedna dva tri ctyri pet sest sedm osm devet",
  "un une deux trois quatre cinq sept huit neuf",
];

const largerNumberWords = [
  "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen",
  "twenty thirty forty fifty sixty seventy eighty ninety hundred double triple",
  "dziesiec jedenascie dwanascie trzynascie czternascie pietnascie szesnascie siedemnascie osiemnascie dziewietnascie",
  "dwadziescia trzydziesci czterdziesci piecdziesiat szescdziesiat siedemdziesiat osiemdziesiat dziewiecdziesiat",
  "sto dwiescie trzysta czterysta piecset szescset siedemset osiemset dziewiecset",
];

const scaleWords = [
  "thousand thousands million millions",
  "tysiac tysiace tysiecy tys milion miliony milionow mln",
];

const wordSetOf = (lines: readonly string[]): ReadonlySet<string> =>
  new Set(lines.flatMap((words) => words.split(" ")));

const numberWords = wordSetOf([...digitWords, ...largerNumberWords]);

const wordsInsideNumbers = wordSetOf([
  ...digitWords,
  ...largerNumberWords,
  ...scaleWords,
]);

const withoutDiacritics = (text: string) =>
  text
    .replaceAll("ł", "l")
    .replaceAll("Ł", "L")
    .normalize("NFD")
    .replaceAll(/\p{Mark}/gu, "")
    .normalize("NFC");

export const isNumberWord = (word: string) =>
  numberWords.has(withoutDiacritics(word.toLowerCase()));

export const canBePartOfANumber = (word: string) =>
  /^\p{N}/u.test(word) ||
  wordsInsideNumbers.has(withoutDiacritics(word.toLowerCase()));
