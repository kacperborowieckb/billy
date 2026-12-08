import type { ShownUndoButton } from "@repo/contracts/transcript";

export interface UndoOffer {
  readonly receiptItemId: string;
  readonly lines: readonly string[];
}

export interface ShownUndoOffer extends UndoOffer {
  readonly undone?: true;
}

const donePrefix = "Done: ";

const buttonTargetLength = 40;

const targetOf = (line: string) =>
  line.startsWith(donePrefix) ? line.slice(donePrefix.length) : line;

export const undoneLineOf = (line: string) => `Undone: ${targetOf(line)}`;

const shortened = (text: string) => {
  if (text.length <= buttonTargetLength) {
    return text;
  }
  const prefix = text.slice(0, buttonTargetLength);
  return `${prefix.isWellFormed() ? prefix : prefix.slice(0, -1)}...`;
};

const labelOf = ({ lines }: UndoOffer, offerCount: number) =>
  offerCount === 1 ? "Undo" : `Undo: ${shortened(targetOf(lines[0] ?? ""))}`;

export const undoButtonsOf = (
  offers: readonly ShownUndoOffer[]
): readonly ShownUndoButton[] =>
  offers.flatMap((offer) =>
    offer.undone === true
      ? []
      : [
          {
            receiptItemId: offer.receiptItemId,
            label: labelOf(offer, offers.length),
          },
        ]
  );

export const textWithUndoneLines = (
  text: string,
  offers: readonly ShownUndoOffer[]
) => {
  const undone = new Set(
    offers.flatMap((offer) => (offer.undone === true ? offer.lines : []))
  );
  return text
    .split("\n")
    .map((line) => (undone.has(line) ? undoneLineOf(line) : line))
    .join("\n");
};
