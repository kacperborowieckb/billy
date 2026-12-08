import { asSchema, jsonSchema, tool } from "ai";
import type { FlexibleSchema, Tool } from "ai";
import { Effect } from "effect";

import { blockedCallReason } from "../approval/tool-gate.ts";
import type { RunToolEffect } from "./run-tool-effect.ts";
import { ToolFailed } from "./tool-failed.ts";

const anyInputWithSchemaOf = <Input>(
  schema: FlexibleSchema<Input>
): FlexibleSchema<Input> =>
  jsonSchema<Input>(() => asSchema(schema).jsonSchema);

export const blockedAiSdkTool = <Input>(
  definition: {
    readonly description: string;
    readonly inputSchema: FlexibleSchema<Input>;
  },
  runEffect: RunToolEffect
): Tool =>
  tool<Input, unknown, Record<string, unknown>>({
    description: definition.description,
    inputSchema: anyInputWithSchemaOf(definition.inputSchema),
    execute: () =>
      runEffect(Effect.fail(new ToolFailed({ message: blockedCallReason }))),
  });
