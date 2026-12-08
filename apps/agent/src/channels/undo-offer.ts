import type { ShownUndoButton } from "@repo/contracts/transcript";
import { Option } from "effect";

export interface UndoOffer {
  readonly receiptItemId: string;
  readonly lines: readonly string[];
  readonly buttonTarget?: string;
}

export interface ShownUndoOffer extends UndoOffer {
  readonly undone?: true;
}

const donePrefix = "Done: ";

const buttonTargetLength = 40;

const grantOfferPrefix = "g";

export const grantOfferIdOf = (grantId: string) =>
  `${grantOfferPrefix}${grantId}`;

export const grantIdOfOfferId = (offerId: string): Option.Option<string> =>
  offerId.startsWith(grantOfferPrefix)
    ? Option.some(offerId.slice(grantOfferPrefix.length))
    : Option.none();

const revokesGrant = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(grantIdOfOfferId(receiptItemId));

const targetOf = (line: string) =>
  line.startsWith(donePrefix) ? line.slice(donePrefix.length) : line;

export const undoneLineOf = (line: string) => `Undone: ${targetOf(line)}`;

export const revokedLineOf = (line: string) => `Revoked: ${line}`;

const settledLineOf = (offer: UndoOffer, line: string) =>
  revokesGrant(offer) ? revokedLineOf(line) : undoneLineOf(line);

const shortened = (text: string) => {
  if (text.length <= buttonTargetLength) {
    return text;
  }
  const prefix = text.slice(0, buttonTargetLength);
  return `${prefix.isWellFormed() ? prefix : prefix.slice(0, -1)}...`;
};

const labelOf = (offer: UndoOffer, offers: readonly UndoOffer[]) => {
  const verb = revokesGrant(offer) ? "Revoke" : "Undo";
  const alike = offers.filter(
    (other) => revokesGrant(other) === revokesGrant(offer)
  );
  return alike.length === 1
    ? verb
    : `${verb}: ${shortened(offer.buttonTarget ?? targetOf(offer.lines[0] ?? ""))}`;
};

export const undoButtonsOf = (
  offers: readonly ShownUndoOffer[]
): readonly ShownUndoButton[] =>
  offers.flatMap((offer) =>
    offer.undone === true
      ? []
      : [
          {
            receiptItemId: offer.receiptItemId,
            label: labelOf(offer, offers),
          },
        ]
  );

export const textWithUndoneLines = (
  text: string,
  offers: readonly ShownUndoOffer[]
) => {
  const settled = new Map(
    offers.flatMap((offer) =>
      offer.undone === true
        ? offer.lines.map((line) => [line, settledLineOf(offer, line)] as const)
        : []
    )
  );
  return text
    .split("\n")
    .map((line) => settled.get(line) ?? line)
    .join("\n");
};
