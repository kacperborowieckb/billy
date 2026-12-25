import type { RecordedUndo } from "./change-undos.ts";
import { reversedChangeWordsOf } from "./reversed-change.ts";
import { putBackWordsOf } from "./undo-put-back-words.ts";

export const partOfSetStaysMessage = (stays: number) =>
  `Not all came back: ${stays} stayed as they are now, because they changed after this change or their time passed. Tell the Owner how many did not come back.`;

export const putBackOf = (recorded: RecordedUndo, stays: number) => ({
  putBack: putBackWordsOf(recorded),
  undoneTool: reversedChangeWordsOf(recorded.inverse).tool,
  ...(stays === 0
    ? {}
    : { notPutBack: stays, next: partOfSetStaysMessage(stays) }),
});
