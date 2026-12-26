import { during } from "@repo/pen-paper/timing";
import type { Span } from "@repo/pen-paper/timing";

import { cues } from "./cues";

const sentences = ["Tell Billy.", "He’ll do it all."] as const;

export const startsOfWords = (sentence: string, { from, to }: Span) => {
  const words = sentence.split(" ");
  const pause = (to - from) / words.length;
  return words.map((_, index) => from + index * pause);
};

const { from, to } = cues.closing.headline;
const secondsPerSentence = (to - from) / sentences.length;

export const headline = sentences.map((sentence, index) => ({
  sentence,
  span: during(from + index * secondsPerSentence, secondsPerSentence),
}));

export const deck = {
  sentence: "Free for personal use. Host it yourself.",
  span: cues.closing.deck,
};
