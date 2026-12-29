import { Schema } from "effect";

import type { FileOp } from "./file-tool-names.ts";
import { filesWith } from "./file-tool-names.ts";

export const fileOpField = <Op extends FileOp>(op: Op) => Schema.Literal(op);

export const fileIdField = Schema.String.pipe(
  Schema.check(Schema.isPattern(/\S/u)),
  Schema.annotate({
    description: `The File id, from the message or the goal that names the File, or from ${filesWith("find")}.`,
  })
);
