export const counted = (count: number, word: string, pluralWord = `${word}s`) =>
  `${count} ${count === 1 ? word : pluralWord}`;

export const listed = (
  word: string,
  values: readonly string[],
  pluralWord = `${word}s`
) =>
  values.length === 0
    ? `no ${pluralWord}`
    : `${counted(values.length, word, pluralWord)}: ${values.map((value) => `"${value}"`).join(", ")}`;

const includesIgnoringCase = (text: string, part: string) =>
  text.toLowerCase().includes(part.toLowerCase());

export const includesAll = (text: string, parts: readonly string[]) =>
  parts.every((part) => includesIgnoringCase(text, part));

export const quotedParts = (parts: readonly string[]) =>
  parts.map((part) => `"${part}"`).join(", ");
