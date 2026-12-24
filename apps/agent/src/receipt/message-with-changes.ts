import { Option } from "effect";

import { countOf } from "../approval/approval-summary.ts";
import type { Receipt, ReceiptItem } from "./receipt.ts";
import { namesChange } from "./spoken-change.ts";

const otherChangesSentence = (count: number) =>
  `There ${count === 1 ? "is" : "are"} ${countOf(count, "more change", "more changes")}. Ask me what I changed to see all.`;

const timesOf = (sentence: string, sentences: readonly string[]) =>
  sentences.filter((other) => other === sentence).length;

const withTimes = (sentence: string, times: number) =>
  times === 1 ? sentence : `${sentence.replace(/\.$/u, "")}, ${times} times.`;

const untoldSentencesOf = (
  text: string,
  { items, maxTold = items.length }: Receipt
) => {
  const untold = items.flatMap(({ told }) =>
    told === undefined ||
    text.includes(told.sentence) ||
    namesChange(text, told.names)
      ? []
      : [told.sentence]
  );
  const shown = [...new Set(untold)].slice(0, maxTold);
  const others = untold.filter((sentence) => !shown.includes(sentence)).length;
  return [
    ...shown.map((sentence) => withTimes(sentence, timesOf(sentence, untold))),
    ...(others > 0 ? [otherChangesSentence(others)] : []),
  ];
};

export const isShownWithButton = ({ isStoppableSend }: ReceiptItem) =>
  isStoppableSend === true;

export const messageWithChanges = (
  text: string,
  receipt: Option.Option<Receipt>
) =>
  Option.match(receipt, {
    onNone: () => text,
    onSome: (kept) =>
      [
        text.trimEnd(),
        untoldSentencesOf(text, kept).join(" "),
        kept.items
          .filter(isShownWithButton)
          .map(({ ownerLine }) => ownerLine)
          .join("\n"),
      ]
        .filter((part) => part.trim() !== "")
        .join("\n\n"),
  });
