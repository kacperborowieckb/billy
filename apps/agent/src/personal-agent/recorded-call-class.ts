import { Schema } from "effect";

import type { CallClass } from "../approval/call-class.ts";
import type { CallClassDefinitions } from "../model-gateway/input-call-class.ts";

export interface RecordedCallClass<Input> {
  readonly cannotBeUndone?: true;
  readonly alwaysAsks?: true;
  readonly outsideWriteClassOf?: (input: Input) => CallClass;
}

export const recordedCallClassOf = <Input>({
  inputSchema,
  cannotBeUndone,
  alwaysAsks,
  outsideWriteClassOf,
}: RecordedCallClass<Input> & {
  readonly inputSchema: Schema.Codec<Input, unknown>;
}): CallClassDefinitions<Input> => ({
  ...(cannotBeUndone === true ? { cannotBeUndone } : {}),
  ...(alwaysAsks === true ? { alwaysAsks } : {}),
  ...(outsideWriteClassOf === undefined
    ? {}
    : {
        outsideWriteClass: {
          isInput: Schema.is(inputSchema),
          of: outsideWriteClassOf,
        },
      }),
});
