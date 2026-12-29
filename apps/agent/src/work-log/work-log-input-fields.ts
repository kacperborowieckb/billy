import { Schema } from "effect";

import type { WorkLogOp } from "./work-log-tool-names.ts";

export const workLogOpField = <Op extends WorkLogOp>(op: Op) =>
  Schema.Literal(op);
