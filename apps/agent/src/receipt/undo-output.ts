import type { ModelMessage } from "ai";
import { Option, Schema } from "effect";

import { toolOutputsOfTool } from "../personal-agent/tool-steps.ts";
import type { UndoneItem } from "./tool-change.ts";
import { undoPutBackWords } from "./undo-put-back-words.ts";

export const undoReceiptItemToolName = "undo_receipt_item";

export const UndoOutput = Schema.Struct({
  undone: Schema.Literal(true),
  itemId: Schema.String,
  putBack: Schema.Literals(undoPutBackWords),
  undoneTool: Schema.String,
  notPutBack: Schema.optionalKey(Schema.Int),
  next: Schema.optionalKey(Schema.String),
});

const decodeOutput = Schema.decodeUnknownOption(UndoOutput);

export const undoneItemsOf = (output: unknown): readonly UndoneItem[] =>
  Option.match(decodeOutput(output), {
    onNone: () => [],
    onSome: ({ itemId, putBack, undoneTool }) => [
      {
        ownerLine: `Undone: ${putBack}`,
        undoneAs: `${putBack} (${itemId})`,
        undoneTool,
      },
    ],
  });

export const undoneItemIdsOf = (steps: readonly ModelMessage[]) =>
  toolOutputsOfTool(steps, undoReceiptItemToolName).flatMap((output) =>
    Option.toArray(decodeOutput(output)).map(({ itemId }) => itemId.trim())
  );
