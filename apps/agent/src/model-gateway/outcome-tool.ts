import { asSchema } from "ai";
import type { FlexibleSchema } from "ai";
import { Effect, Option } from "effect";

import { callClassified } from "../approval/call-class.ts";
import { storingNoStandingInstruction } from "../approval/standing-instruction.ts";
import { noTargetFingerprint } from "../approval/target-fingerprint.ts";
import { changeReportOf } from "../receipt/tool-change.ts";
import {
  decodedInput,
  inputValidationOf,
  noExpectedFingerprint,
  noGrant,
  noReadUrl,
  ToolFailed,
} from "./agent-tool.ts";
import type { AgentTool } from "./agent-tool.ts";
import { ownerValuesNeededCheckOf } from "./input-owner-words.ts";
import { storedInputOfSchema } from "./stored-input.ts";
import { abilityOf } from "./tool-ability.ts";
import type { ToolAbility } from "./tool-ability.ts";

export const outcomeToolRunMessage =
  "An outcome tool does nothing by itself, so code cannot run it";

interface OutcomeToolDefinition<Input> {
  readonly description: string;
  readonly ability?: ToolAbility;
  readonly inputSchema: FlexibleSchema<Input>;
  readonly refusalOf?: (input: Input) => Effect.Effect<Option.Option<string>>;
}

const refusalCheckOf = <Input>({
  inputSchema,
  refusalOf,
}: OutcomeToolDefinition<Input>) =>
  refusalOf === undefined
    ? {}
    : {
        refusalOfInput: (input: unknown) =>
          decodedInput(inputSchema, input).pipe(
            Effect.matchEffect({
              onFailure: ({ message }) => Effect.succeed(Option.some(message)),
              onSuccess: refusalOf,
            })
          ),
      };

export const outcomeTool = <Input>(
  definition: OutcomeToolDefinition<Input>
): AgentTool => ({
  description: definition.description,
  ...abilityOf(definition),
  inputJsonSchema: () => asSchema(definition.inputSchema).jsonSchema,
  ...callClassified({ callClass: "Read" }),
  outsideDestinationsOf: () => [],
  sendsOnlyBoundedValues: () => false,
  isPrivateAddition: () => false,
  changesSeveralRecords: () => false,
  readUrlOf: noReadUrl,
  expectedFingerprintOf: noExpectedFingerprint,
  targetFingerprintOf: noTargetFingerprint,
  hasExternalEffectOf: () => Effect.succeed(false),
  isUndoable: () => false,
  storesStandingInstruction: storingNoStandingInstruction,
  storedInputOf: (input) =>
    storedInputOfSchema(
      () => asSchema(definition.inputSchema).jsonSchema,
      input
    ),
  followUpOf: () => Option.none(),
  grantOf: noGrant,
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
  codeOfferOf: () => Effect.succeedNone,
  ownerValuesNeededOf: ownerValuesNeededCheckOf(undefined),
  executeApproved: () =>
    Effect.fail(new ToolFailed({ message: outcomeToolRunMessage })),
  runAllowed: () =>
    Effect.fail(new ToolFailed({ message: outcomeToolRunMessage })),
  validateInput: inputValidationOf(definition.inputSchema),
  ...refusalCheckOf(definition),
  endsModelLoop: true,
});
