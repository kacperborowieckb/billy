import { asSchema, jsonSchema, tool } from "ai";
import type { FlexibleSchema, JSONSchema7, Tool } from "ai";
import { Data, Effect, Result, Schema } from "effect";

import { asUnknownOutcome } from "../approval/approval-answering.ts";
import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import {
  approvalSummaryOf,
  ownerSummaryOf,
} from "../approval/approval-summary.ts";
import type {
  ApprovalSummaryOf,
  InputApprovalSummary,
  InputOwnerSummary,
  OwnerSummaryOf,
} from "../approval/approval-summary.ts";
import { riskClassified } from "../approval/risk-class.ts";
import type {
  InputRiskClass,
  RiskClass,
  RiskClassified,
} from "../approval/risk-class.ts";
import { blockedCallReason } from "../approval/tool-gate.ts";
import type { GateDecision, GatedTool } from "../approval/tool-gate.ts";
import type {
  ServerAnswer,
  ServerQuestion,
} from "../mcp/mcp-server-question.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { ToolChange } from "../receipt/tool-change.ts";
import { reportingUntappedRun } from "./untapped-run.ts";
import type { UntappedRunObserver } from "./untapped-run.ts";

export class ToolFailed extends Data.TaggedError("ToolFailed")<{
  readonly message: string;
  readonly unconfirmed?: true;
}> {}

export const unexpectedToolFailureMessage = "The tool failed unexpectedly";

export type RunToolEffect = <Output>(
  effect: Effect.Effect<Output, ToolFailed>
) => Promise<Output>;

export type ToolInputGate = (input: unknown) => GateDecision;

export type InputJsonSchema = () => JSONSchema7 | PromiseLike<JSONSchema7>;

export interface AgentTool extends GatedTool {
  readonly description: string;
  readonly inputJsonSchema: InputJsonSchema;
  readonly approvalSummaryOf: ApprovalSummaryOf;
  readonly actionSummaryOf: ApprovalSummaryOf;
  readonly ownerSummaryOf: OwnerSummaryOf;
  readonly approvalExpiryMillis?: number;
  readonly hasExternalEffect?: true;
  readonly isUndoable: (input: unknown) => boolean;
  readonly changeOf: (input: unknown) => ToolChange | undefined;
  readonly reportsNotRun: (output: unknown) => boolean;
  readonly offeredActionTools?: AgentTools;
  readonly decodedInputOf: (
    input: unknown
  ) => Effect.Effect<unknown, ToolFailed>;
  readonly approvedRunOutcomeOf?: (output: unknown) => ApprovalRunOutcome;
  readonly expectedFingerprintOf: (input: unknown) => string | undefined;
  readonly chosenInputOf?: (
    input: unknown
  ) => Effect.Effect<unknown, ToolFailed>;
  readonly actionInputOf: (
    input: unknown
  ) => Effect.Effect<unknown, ToolFailed>;
  readonly executeApproved: (
    frozenInput: unknown,
    approved: ApprovedCall
  ) => Effect.Effect<unknown, ToolFailed>;
  readonly toAiSdkTool: (
    runEffect: RunToolEffect,
    gate: ToolInputGate,
    ranWithoutTap?: UntappedRunObserver
  ) => Tool;
}

export type AgentTools = Readonly<Record<string, AgentTool>>;

export const effectInputSchema = <Input>(
  schema: Schema.Codec<Input, unknown>
): FlexibleSchema<Input> =>
  jsonSchema<Input>(Schema.toJsonSchemaDocument(schema).schema as JSONSchema7, {
    validate: (value) =>
      Result.match(Schema.decodeUnknownResult(schema)(value), {
        onSuccess: (decoded) => ({ success: true, value: decoded }),
        onFailure: (issue) => ({
          success: false,
          error: new Error(String(issue)),
        }),
      }),
  });

export interface InputCheck<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly holds: (input: Input) => boolean;
}

const inputCheckOf =
  <Input>(check: InputCheck<Input> | undefined) =>
  (input: unknown) =>
    check !== undefined && check.isInput(input) && check.holds(input);

export interface InputChange<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => ToolChange | undefined;
}

const changeOfCall =
  <Input>(change: ToolChange | InputChange<Input> | undefined) =>
  (input: unknown) => {
    if (change === undefined || !("isInput" in change)) {
      return change;
    }
    return change.isInput(input) ? change.of(input) : undefined;
  };

export const noChange = changeOfCall<unknown>(undefined);

export const neverReportsNotRun = () => false;

export interface InputRefusal<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => string | undefined;
}

const refusalOf =
  <Input>(refusal: InputRefusal<Input> | undefined) =>
  (input: unknown) =>
    refusal !== undefined && refusal.isInput(input)
      ? refusal.of(input)
      : undefined;

export const noRefusal = refusalOf<unknown>(undefined);

export const noTools: AgentTools = {};

export const toolNamed = (
  tools: AgentTools,
  name: string
): AgentTool | undefined =>
  Object.hasOwn(tools, name) ? tools[name] : undefined;

export type ToolApproval<Input> =
  | {
      readonly riskClass: "read";
      readonly riskClassOfInput?: undefined;
      readonly approvalSummary?: undefined;
      readonly actionSummary?: undefined;
      readonly approvalExpiryMillis?: undefined;
      readonly offeredActionTools?: undefined;
    }
  | {
      readonly riskClass: "needsApproval";
      readonly offeredActionTools: AgentTools;
      readonly riskClassOfInput?: undefined;
      readonly approvalSummary?: undefined;
      readonly actionSummary?: undefined;
      readonly approvalExpiryMillis?: undefined;
    }
  | {
      readonly riskClass: RiskClass;
      readonly offeredActionTools?: undefined;
      readonly riskClassOfInput?: InputRiskClass<Input>;
      readonly approvalSummary: InputApprovalSummary<Input>;
      readonly actionSummary?: InputApprovalSummary<Input>;
      readonly approvalExpiryMillis?: number;
    };

export interface InputDestinations<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => readonly string[];
}

const destinationsOf =
  <Input>(destinations: InputDestinations<Input> | undefined) =>
  (input: unknown) =>
    destinations !== undefined && destinations.isInput(input)
      ? destinations.of(input)
      : [];

export interface InputFingerprint<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => string | undefined;
}

const fingerprintOf =
  <Input>(fingerprint: InputFingerprint<Input> | undefined) =>
  (input: unknown) =>
    fingerprint !== undefined && fingerprint.isInput(input)
      ? fingerprint.of(input)
      : undefined;

export const noExpectedFingerprint = fingerprintOf<unknown>(undefined);

export interface InputChoice<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => Effect.Effect<Input, ToolFailed>;
}

const replacedInputOf =
  <Input>(choice: InputChoice<Input> | undefined) =>
  (input: unknown): Effect.Effect<unknown, ToolFailed> =>
    choice !== undefined && choice.isInput(input)
      ? choice.of(input)
      : Effect.succeed(input);

export interface QuestionTurn {
  readonly turnEventId: string;
  readonly trustLevel: TrustLevel;
}

export interface AnsweredServerQuestion {
  readonly question: ServerQuestion;
  readonly answer: ServerAnswer;
}

export interface OwnerApproval {
  readonly expectedFingerprint: string | undefined;
  readonly questionTurn: QuestionTurn;
  readonly serverAnswer?: AnsweredServerQuestion | undefined;
}

export interface ApprovedCall extends OwnerApproval {
  readonly toolCallId: string;
}

export interface ToolCall {
  readonly toolCallId: string;
  readonly modelStepKey: number;
  readonly markedUntrusted: boolean;
  readonly ownerApproval: OwnerApproval | undefined;
}

type AgentToolDefinition<Input, Output> = ToolApproval<Input> & {
  readonly description: string;
  readonly inputSchema: FlexibleSchema<Input>;
  readonly marksItsWorkUntrusted?: InputCheck<Input>;
  readonly refusalWhenUntrusted?: InputRefusal<Input>;
  readonly outsideDestinations?: InputDestinations<Input>;
  readonly expectedFingerprint?: InputFingerprint<Input>;
  readonly chosenInput?: InputChoice<Input>;
  readonly actionInput?: InputChoice<Input>;
  readonly ownerSummary?: InputOwnerSummary<Input>;
  readonly codeWrittenInput?: (input: Input) => Input;
  readonly hasExternalEffect?: true;
  readonly undoable?: InputCheck<Input>;
  readonly change?: ToolChange | InputChange<Input>;
  readonly reportsNotRun?: (output: unknown) => boolean;
  readonly approvedRunOutcomeOf?: (output: Output) => ApprovalRunOutcome;
  readonly execute: (
    input: Input,
    call: ToolCall
  ) => Effect.Effect<Output, ToolFailed>;
};

const anyInputWithSchemaOf = <Input>(
  schema: FlexibleSchema<Input>
): FlexibleSchema<Input> =>
  jsonSchema<Input>(() => asSchema(schema).jsonSchema);

const blockedAiSdkTool = <Input>(
  definition: Pick<
    AgentToolDefinition<Input, unknown>,
    "description" | "inputSchema"
  >,
  runEffect: RunToolEffect
): Tool =>
  tool<Input, unknown, Record<string, unknown>>({
    description: definition.description,
    inputSchema: anyInputWithSchemaOf(definition.inputSchema),
    execute: () =>
      runEffect(Effect.fail(new ToolFailed({ message: blockedCallReason }))),
  });

export const frozenInputMismatchMessage =
  "The approved input no longer matches the input of this tool";

const unvalidatedInputIssue = "The input could not be read";

const decodedInput = <Input>(schema: FlexibleSchema<Input>, input: unknown) =>
  Effect.tryPromise({
    try: () => Promise.resolve(asSchema(schema).validate?.(input)),
    catch: () => new ToolFailed({ message: unvalidatedInputIssue }),
  }).pipe(
    Effect.flatMap((validation) =>
      validation?.success === true
        ? Effect.succeed(validation.value)
        : Effect.fail(
            new ToolFailed({
              message: validation?.error.message ?? unvalidatedInputIssue,
            })
          )
    )
  );

const validatedInput = <Input>(schema: FlexibleSchema<Input>, input: unknown) =>
  decodedInput(schema, input).pipe(
    Effect.mapError(
      () => new ToolFailed({ message: frozenInputMismatchMessage })
    )
  );

const executeApprovedOf =
  <Input, Output>(
    definition: AgentToolDefinition<Input, Output>,
    { riskClassOf }: RiskClassified
  ) =>
  (frozenInput: unknown, { toolCallId, ...ownerApproval }: ApprovedCall) =>
    riskClassOf(frozenInput) === "blocked"
      ? Effect.fail(new ToolFailed({ message: blockedCallReason }))
      : validatedInput(definition.inputSchema, frozenInput).pipe(
          Effect.flatMap((input) =>
            definition.execute(input, {
              toolCallId,
              modelStepKey: 0,
              markedUntrusted:
                ownerApproval.questionTurn.trustLevel === "untrusted" &&
                inputCheckOf(definition.marksItsWorkUntrusted)(input),
              ownerApproval,
            })
          )
        );

interface GatedRun<Input> {
  readonly input: Input;
  readonly toolCallId: string;
  readonly modelStepKey: number;
}

interface RunGate extends Pick<RiskClassified, "riskClassOf"> {
  readonly decisionOf: ToolInputGate;
  readonly ranWithoutTap: UntappedRunObserver | undefined;
}

const gatedRun = <Input, Output>(
  definition: AgentToolDefinition<Input, Output>,
  { decisionOf, riskClassOf, ranWithoutTap }: RunGate,
  { input, ...call }: GatedRun<Input>
) => {
  const decision = decisionOf(input);
  if (decision._tag === "Deny") {
    return Effect.fail(new ToolFailed({ message: decision.reason }));
  }
  const { codeWrittenInput, approvedRunOutcomeOf } = definition;
  return definition
    .execute(
      codeWrittenInput !== undefined && decision._tag === "RunCodeWrittenInput"
        ? codeWrittenInput(input)
        : input,
      {
        ...call,
        markedUntrusted: decision._tag === "RunMarkedUntrusted",
        ownerApproval: undefined,
      }
    )
    .pipe(
      reportingUntappedRun({
        decision,
        call: { input, riskClass: riskClassOf(input) },
        ranWithoutTap,
        approvedRunOutcomeOf,
      })
    );
};

export const agentTool = <Input, Output>(
  definition: AgentToolDefinition<Input, Output>
): AgentTool => {
  const classified = riskClassified(
    definition.riskClass,
    definition.riskClassOfInput
  );
  return {
    description: definition.description,
    inputJsonSchema: () => asSchema(definition.inputSchema).jsonSchema,
    executeApproved: executeApprovedOf(definition, classified),
    decodedInputOf: (input) => decodedInput(definition.inputSchema, input),
    isUndoable: inputCheckOf(definition.undoable),
    changeOf: changeOfCall(definition.change),
    reportsNotRun: definition.reportsNotRun ?? neverReportsNotRun,
    ...(definition.offeredActionTools === undefined
      ? {}
      : { offeredActionTools: definition.offeredActionTools }),
    ...classified,
    marksItsWorkUntrusted: inputCheckOf(definition.marksItsWorkUntrusted),
    hasCodeWrittenInput: definition.codeWrittenInput !== undefined,
    refusalWhenUntrustedOf: refusalOf(definition.refusalWhenUntrusted),
    outsideDestinationsOf: destinationsOf(definition.outsideDestinations),
    expectedFingerprintOf: fingerprintOf(definition.expectedFingerprint),
    ...(definition.chosenInput === undefined
      ? {}
      : { chosenInputOf: replacedInputOf(definition.chosenInput) }),
    actionInputOf: replacedInputOf(definition.actionInput),
    ...(definition.hasExternalEffect === true
      ? { hasExternalEffect: true as const }
      : {}),
    ...(definition.approvedRunOutcomeOf === undefined
      ? {}
      : {
          approvedRunOutcomeOf: asUnknownOutcome(
            definition.approvedRunOutcomeOf
          ),
        }),
    approvalSummaryOf: approvalSummaryOf(definition.approvalSummary),
    actionSummaryOf: approvalSummaryOf(
      definition.actionSummary ?? definition.approvalSummary
    ),
    ownerSummaryOf: ownerSummaryOf(definition.ownerSummary),
    ...(definition.approvalExpiryMillis === undefined
      ? {}
      : { approvalExpiryMillis: definition.approvalExpiryMillis }),
    toAiSdkTool: (runEffect, gate, ranWithoutTap) =>
      definition.riskClass === "blocked"
        ? blockedAiSdkTool(definition, runEffect)
        : tool<Input, unknown, Record<string, unknown>>({
            description: definition.description,
            inputSchema: definition.inputSchema,
            execute: (input: Input, { toolCallId, messages }) =>
              runEffect(
                gatedRun(
                  definition,
                  {
                    decisionOf: gate,
                    riskClassOf: classified.riskClassOf,
                    ranWithoutTap,
                  },
                  { input, toolCallId, modelStepKey: messages.length }
                )
              ),
          }),
  };
};

export const runToolEffect =
  (
    runPromise: <Output>(effect: Effect.Effect<Output>) => Promise<Output>
  ): RunToolEffect =>
  async (effect) => {
    const outcome = await runPromise(
      effect.pipe(
        Effect.map((value) => ({ _tag: "Succeeded", value }) as const),
        Effect.catchTag("ToolFailed", (failure) =>
          Effect.succeed({ _tag: "Failed", message: failure.message } as const)
        ),
        Effect.catchCause(() =>
          Effect.succeed({
            _tag: "Failed",
            message: unexpectedToolFailureMessage,
          } as const)
        )
      )
    );
    if (outcome._tag === "Failed") {
      throw new Error(outcome.message);
    }
    return outcome.value;
  };
