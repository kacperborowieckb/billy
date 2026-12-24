import { Option } from "effect";

import { countOf } from "../approval/approval-summary.ts";
import type { Receipt, ReceiptCase, ReceiptItem } from "./receipt.ts";
import { namesChange } from "./spoken-change.ts";

type Outcome = "ran" | "not_run" | "unconfirmed";

const outcomeOfCase: Readonly<Record<ReceiptCase, Outcome>> = {
  saved: "ran",
  undone: "ran",
  queued: "ran",
  done: "ran",
  unconfirmed: "unconfirmed",
  not_done: "not_run",
};

const sentenceOfOthers: Readonly<Record<Outcome, (count: number) => string>> = {
  ran: (count) =>
    `There ${count === 1 ? "is" : "are"} ${countOf(count, "more change", "more changes")}. Ask me what I changed to see all.`,
  unconfirmed: (count) =>
    `I am not sure about ${countOf(count, "more change", "more changes")}.`,
  not_run: (count) =>
    `I could not make ${countOf(count, "more change", "more changes")}.`,
};

const outcomes: readonly Outcome[] = ["ran", "unconfirmed", "not_run"];

const timesOf = (sentence: string, sentences: readonly string[]) =>
  sentences.filter((other) => other === sentence).length;

const withTimes = (sentence: string, times: number) =>
  times === 1 ? sentence : `${sentence.replace(/\.$/u, "")}, ${times} times.`;

const untoldSentencesOf = (
  text: string,
  { items, maxTold = items.length }: Receipt
) => {
  const untoldItems = items.flatMap(({ case: itemCase, told }) =>
    told === undefined ||
    text.includes(told.sentence) ||
    namesChange(text, told.names)
      ? []
      : [{ sentence: told.sentence, outcome: outcomeOfCase[itemCase] }]
  );
  const untold = untoldItems.map(({ sentence }) => sentence);
  const shown = [...new Set(untold)].slice(0, maxTold);
  const others = untoldItems.filter(
    ({ sentence }) => !shown.includes(sentence)
  );
  return [
    ...shown.map((sentence) => withTimes(sentence, timesOf(sentence, untold))),
    ...outcomes.flatMap((outcome) => {
      const count = others.filter((other) => other.outcome === outcome).length;
      return count === 0 ? [] : [sentenceOfOthers[outcome](count)];
    }),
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
