import type { BillyPages } from "../billy-page/billy-pages.ts";
import type { UndoInverse } from "./undo-inverse.ts";

export type PageInverse = Extract<
  UndoInverse,
  { readonly _tag: "RestorePage" | "RestorePageVersion" }
>;

export type PagesOfUndo = Pick<
  BillyPages["Service"],
  | "currentNameOf"
  | "isUnchangedSinceChange"
  | "isUnchangedSinceDelete"
  | "putBackIfDeleted"
  | "undoChangeIfUnchanged"
>;

export const isPageInverse = (inverse: UndoInverse): inverse is PageInverse =>
  inverse._tag === "RestorePage" || inverse._tag === "RestorePageVersion";

export const isPageUnchangedSince = (
  pages: PagesOfUndo,
  inverse: PageInverse
) =>
  inverse._tag === "RestorePage"
    ? pages.isUnchangedSinceDelete(inverse)
    : pages.isUnchangedSinceChange(inverse);

export const putPageBack = (pages: PagesOfUndo, inverse: PageInverse) =>
  inverse._tag === "RestorePage"
    ? pages.putBackIfDeleted(inverse)
    : pages.undoChangeIfUnchanged(inverse);
