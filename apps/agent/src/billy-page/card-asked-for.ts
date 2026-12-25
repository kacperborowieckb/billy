import { textFoundInWords } from "../routine/owner-words.ts";
import type { BillyPagesCall } from "./billy-pages-input.ts";
import type { StoredPage } from "./billy-pages.ts";

export const isCardAskedFor = (
  { name }: Pick<StoredPage, "name">,
  { askedWith }: Pick<BillyPagesCall, "askedWith">,
  ownerWords: string | undefined
) =>
  ownerWords !== undefined &&
  [name, askedWith ?? ""].some((text) => textFoundInWords(text, ownerWords));
