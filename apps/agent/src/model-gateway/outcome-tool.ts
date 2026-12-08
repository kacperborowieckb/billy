import { asSchema, jsonSchema, tool } from "ai";
import type { FlexibleSchema } from "ai";
import { Effect, Option } from "effect";

import { callClassified } from "../approval/call-class.ts";
import { storingNoStandingInstruction } from "../approval/standing-instruction.ts";
import { noTargetFingerprint } from "../approval/target-fingerprint.ts";
import { changeReportOf } from "../receipt/tool-change.ts";
import { noExpectedFingerprint, ToolFailed } from "./agent-tool.ts";
import type { AgentTool } from "./agent-tool.ts";
import { ownerWordsCheckOf } from "./input-owner-words.ts";
import { storedInputOfSchema } from "./stored-input.ts";

export const outcomeToolRunMessage =
  "An outcome tool does nothing by itself, so code cannot run it";

interface OutcomeToolDefinition<Input> {
  readonly description: string;
  readonly inputSchema: FlexibleSchema<Input>;
}

export const outcomeTool = <Input>(
  definition: OutcomeToolDefinition<Input>
): AgentTool => ({
  description: definition.description,
  inputJsonSchema: () => asSchema(definition.inputSchema).jsonSchema,
  ...callClassified({ callClass: "Read" }),
  marksItsWorkUntrusted: () => false,
  outsideDestinationsOf: () => [],
  sendsOnlyBoundedValues: () => false,
  expectedFingerprintOf: noExpectedFingerprint,
  targetFingerprintOf: noTargetFingerprint,
  hasExternalEffectOf: () => Effect.succeed(false),
  hasCodeWrittenInput: false,
  writesOnlyFromOwnerWords: false,
  isUndoable: () => false,
  storesStandingInstruction: storingNoStandingInstruction,
  storedInputOf: (input) =>
    storedInputOfSchema(
      () => asSchema(definition.inputSchema).jsonSchema,
      input
    ),
  followUpOf: () => Option.none(),
  ...changeReportOf({}),
  decodedInputOf: () =>
    Effect.fail(new ToolFailed({ message: outcomeToolRunMessage })),
  approvalSummaryOf: () => Effect.succeed(Option.none()),
  actionSummaryOf: () => Effect.succeed(Option.none()),
  actionInputOf: () =>
    Effect.fail(new ToolFailed({ message: outcomeToolRunMessage })),
  ownerSummaryOf: () => Effect.succeedNone,
  shortLineOf: () => Effect.succeedNone,
  codeCardOf: () => Effect.succeedNone,
  ...ownerWordsCheckOf(undefined),
  executeApproved: () =>
    Effect.fail(new ToolFailed({ message: outcomeToolRunMessage })),
  toAiSdkTool: () =>
    tool<Input, unknown, Record<string, unknown>>({
      description: definition.description,
      inputSchema: definition.inputSchema,
      outputSchema: jsonSchema<unknown>({}),
    }),
});
