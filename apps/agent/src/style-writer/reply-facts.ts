import type { ReplyFacts } from "./style-writer-request.ts";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const emojiPattern = /^\p{RGI_Emoji}$/v;

const emojiCountOf = (text: string) =>
  [...graphemes.segment(text)].filter(({ segment }) =>
    emojiPattern.test(segment)
  ).length;

export const replyFactsOf = (
  text: string,
  tools: readonly string[]
): ReplyFacts => ({
  characters: [...text].length,
  lines: text.split("\n").filter((line) => line.trim() !== "").length,
  emoji: emojiCountOf(text),
  tools: [...new Set(tools)].toSorted(),
});
