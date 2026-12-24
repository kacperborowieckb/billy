export const withTold = (text: string, ...sentences: readonly string[]) =>
  [text, sentences.join(" ")].join("\n\n");
