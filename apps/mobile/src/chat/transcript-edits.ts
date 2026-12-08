import type { ShownApproval, TranscriptItem } from "@repo/contracts/transcript";

type TextEdit = Extract<TranscriptItem, { _tag: "BillyTextEdited" }>;

export const editedTextsOf = (items: readonly TranscriptItem[]) =>
  new Map(
    items.flatMap((item): [string, TextEdit][] =>
      item._tag === "BillyTextEdited" ? [[item.editsItemId, item]] : []
    )
  );

export const withTextEdit = <Item extends TranscriptItem>(
  item: Item,
  edit: TextEdit | undefined
): Item =>
  item._tag !== "BillyText" || edit === undefined
    ? item
    : { ...item, text: edit.text, undoButtons: edit.undoButtons };

export const editedApprovalsOf = (items: readonly TranscriptItem[]) => {
  const edited = new Map<string, readonly ShownApproval[]>();
  for (const item of items) {
    if (item._tag === "ApprovalsEdited") {
      edited.set(item.editsItemId, item.approvals);
    }
  }
  return edited;
};
