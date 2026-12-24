import { Option } from "effect";

import type { Receipt, ReceiptItem } from "./receipt.ts";
import { namesChange } from "./spoken-change.ts";

const mayHaveFailed = ({ case: itemCase }: ReceiptItem) =>
  itemCase === "not_done" || itemCase === "unconfirmed";

const timesOf = (sentence: string, sentences: readonly string[]) =>
  sentences.filter((other) => other === sentence).length;

const withTimes = (sentence: string, times: number) =>
  times === 1 ? sentence : `${sentence.replace(/\.$/u, "")}, ${times} times.`;

const isToldIn = (text: string, { told }: ReceiptItem) =>
  told === undefined ||
  text.includes(told.sentence) ||
  namesChange(text, told.names);

export const changesNotNamedIn = (
  text: string,
  receipt: Option.Option<Receipt>
): Option.Option<Receipt> =>
  Option.flatMap(receipt, ({ items }) => {
    const [first, ...rest] = items.filter((item) => !isToldIn(text, item));
    return first === undefined
      ? Option.none()
      : Option.some({ items: [first, ...rest] });
  });

const untoldSentencesOf = (text: string, items: readonly ReceiptItem[]) =>
  items.flatMap((item) =>
    item.told === undefined || isToldIn(text, item) ? [] : [item.told.sentence]
  );

const countedSentencesOf = (sentences: readonly string[]) =>
  [...new Set(sentences)].map((sentence) =>
    withTimes(sentence, timesOf(sentence, sentences))
  );

const toldSentencesOf = (text: string, { items }: Receipt) =>
  countedSentencesOf([
    ...untoldSentencesOf(
      text,
      items.filter((item) => !mayHaveFailed(item))
    ),
    ...untoldSentencesOf(text, items.filter(mayHaveFailed)),
  ]);

export const isShownWithButton = ({ isStoppableSend }: ReceiptItem) =>
  isStoppableSend === true;

export const changesBeforeMessage = (
  text: string,
  receipt: Option.Option<Receipt>
) =>
  [
    ...Option.toArray(receipt).map((kept) =>
      toldSentencesOf(text, kept).join(" ")
    ),
    text,
  ]
    .filter((part) => part !== "")
    .join("\n\n");

export const messageWithChanges = (
  text: string,
  receipt: Option.Option<Receipt>
) =>
  Option.match(receipt, {
    onNone: () => text,
    onSome: (kept) =>
      [
        text.trimEnd(),
        toldSentencesOf(text, kept).join(" "),
        kept.items
          .filter(isShownWithButton)
          .map(({ ownerLine }) => ownerLine)
          .join("\n"),
      ]
        .filter((part) => part.trim() !== "")
        .join("\n\n"),
  });
