import { asSchema, jsonSchema, tool } from "ai";
import type { FlexibleSchema, JSONSchema7, JSONValue, Tool } from "ai";
import { Effect, Result, Schema } from "effect";

import { asUnknownOutcome } from "../approval/approval-answering.ts";
import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import {
  approvalSummaryOf,
  shownLinesOf,
} from "../approval/approval-summary.ts";
import type {
  ApprovalSummaryOf,
  InputApprovalSummary,
  ShownLineDefinitions,
  ShownLines,
} from "../approval/approval-summary.ts";
import { riskClassified } from "../approval/risk-class.ts";
import type {
  InputRiskClass,
  RiskClass,
  RiskClassified,
} from "../approval/risk-class.ts";
import { standingInstructionCheckOf } from "../approval/standing-instruction.ts";
import type { InputStandingInstruction } from "../approval/standing-instruction.ts";
import { targetFingerprintOfInput } from "../approval/target-fingerprint.ts";
import type {
  InputTargetFingerprint,
  TargetFingerprintOf,
} from "../approval/target-fingerprint.ts";
import { blockedCallReason } from "../approval/tool-gate.ts";
import type { GateDecision, GatedTool } from "../approval/tool-gate.ts";
import { changeReportOf } from "../receipt/tool-change.ts";
import type { ChangeReport } from "../receipt/tool-change.ts";
import { blockedAiSdkTool } from "./blocked-ai-sdk-tool.ts";
import type { DeniedRunObserver } from "./denied-run.ts";
import { callClassDeclarationsOf } from "./input-call-class.ts";
import type { CallClassDefinitions } from "./input-call-class.ts";
import { inputCheckOf } from "./input-check.ts";
import type { InputCheck } from "./input-check.ts";
import { externalEffectOf } from "./input-external-effect.ts";
import type { InputExternalEffect } from "./input-external-effect.ts";
import {
  followUpFocusOf,
  followUpOf,
  storedInputOf,
} from "./input-follow-up.ts";
import type { InputFollowUp } from "./input-follow-up.ts";
import {
  tappedMarkOf,
  marksWorkUntrusted,
  ownerWordsCheckOf,
  ownerWordsOfDecision,
} from "./input-owner-words.ts";
import type { OwnerWordsCheck, OwnerWordsChecks } from "./input-owner-words.ts";
import type { RunToolEffect } from "./run-tool-effect.ts";
import { storedInputChoiceOf } from "./stored-input.ts";
import type { InputStored } from "./stored-input.ts";
import { targetReportOf } from "./target-report.ts";
import type { TargetReport } from "./target-report.ts";
import type { ApprovedCall, ToolCall } from "./tool-call.ts";
import { ToolFailed, unexpectedToolFailureMessage } from "./tool-failed.ts";
import { reportingUntappedRun } from "./untapped-run.ts";
import type { UntappedRunObserver } from "./untapped-run.ts";

export type ToolInputGate = (
  input: unknown,
  toolCallId?: string
) => GateDecision;

export type InputJsonSchema = () => JSONSchema7 | PromiseLike<JSONSchema7>;

export interface RunObservers {
  readonly ranWithoutTap: UntappedRunObserver | undefined;
  readonly denied: DeniedRunObserver | undefined;
}

export interface AgentTool
  extends GatedTool, ChangeReport, ShownLines, OwnerWordsChecks, TargetReport {
  readonly description: string;
  readonly inputJsonSchema: InputJsonSchema;
  readonly approvalSummaryOf: ApprovalSummaryOf;
  readonly actionSummaryOf: ApprovalSummaryOf;
  readonly approvalExpiryMillis?: number;
  readonly hasExternalEffect?: true;
  readonly hasExternalEffectOf: (input: unknown) => Effect.Effect<boolean>;
  readonly storedInputOf: (input: unknown) => Effect.Effect<JSONValue>;
  readonly offeredActionTools?: AgentTools;
  readonly decodedInputOf: (
    input: unknown
  ) => Effect.Effect<unknown, ToolFailed>;
  readonly approvedRunOutcomeOf?: (output: unknown) => ApprovalRunOutcome;
  readonly expectedFingerprintOf: (input: unknown) => string | undefined;
  readonly targetFingerprintOf: TargetFingerprintOf;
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
    observers?: RunObservers
  ) => Tool;
}

export type AgentTools = Readonly<Record<string, AgentTool>>;

export const NoToolInput = Schema.Record(Schema.String, Schema.Never);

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
      readonly targetFingerprint?: undefined;
      readonly approvalExpiryMillis?: undefined;
      readonly offeredActionTools?: undefined;
    }
  | {
      readonly riskClass: "needsApproval";
      readonly offeredActionTools: AgentTools;
      readonly riskClassOfInput?: undefined;
      readonly approvalSummary?: undefined;
      readonly actionSummary?: undefined;
      readonly targetFingerprint?: undefined;
      readonly approvalExpiryMillis?: undefined;
    }
  | {
      readonly riskClass: RiskClass;
      readonly offeredActionTools?: undefined;
      readonly riskClassOfInput?: InputRiskClass<Input>;
      readonly approvalSummary: InputApprovalSummary<Input>;
      readonly actionSummary?: InputApprovalSummary<Input>;
      readonly targetFingerprint?: InputTargetFingerprint<Input>;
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

export { ToolFailed, unexpectedToolFailureMessage };
export { runToolEffect } from "./run-tool-effect.ts";
export type { RunToolEffect } from "./run-tool-effect.ts";

export type {
  AnsweredServerQuestion,
  ApprovedCall,
  OwnerApproval,
  QuestionTurn,
  ToolCall,
} from "./tool-call.ts";

type AgentToolDefinition<Input, Output> = ToolApproval<Input> &
  Partial<ChangeReport> &
  ShownLineDefinitions<Input> &
  CallClassDefinitions<Input> & {
    readonly description: string;
    readonly targetLabelOf?: TargetReport["targetLabelOf"];
    readonly inputSchema: FlexibleSchema<Input>;
    readonly marksItsWorkUntrusted?: InputCheck<Input>;
    readonly writesOnlyFromOwnerWords?: true;
    readonly outsideDestinations?: InputDestinations<Input>;
    readonly sendsOnlyBoundedValues?: InputCheck<Input>;
    readonly storedInput?: InputStored<Input>;
    readonly expectedFingerprint?: InputFingerprint<Input>;
    readonly chosenInput?: InputChoice<Input>;
    readonly actionInput?: InputChoice<Input>;
    readonly codeWrittenInput?: (input: Input) => Input;
    readonly followUp?: InputFollowUp<Input>;
    readonly hasExternalEffect?: true;
    readonly externalEffectOfInput?: InputExternalEffect<Input>;
    readonly undoable?: InputCheck<Input>;
    readonly routineChange?: InputCheck<Input>;
    readonly ownerWordsCheck?: OwnerWordsCheck<Input>;
    readonly standingInstruction?: InputStandingInstruction<Input>;
    readonly approvedRunOutcomeOf?: (output: Output) => ApprovalRunOutcome;
    readonly execute: (
      input: Input,
      call: ToolCall
    ) => Effect.Effect<Output, ToolFailed>;
  };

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
              ...tappedMarkOf(definition, input, ownerApproval),
              boundedRead: false,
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
  readonly denied: DeniedRunObserver | undefined;
}

const gatedRun = <Input, Output>(
  definition: AgentToolDefinition<Input, Output>,
  { decisionOf, riskClassOf, ranWithoutTap, denied }: RunGate,
  { input, ...call }: GatedRun<Input>
) => {
  const decision = decisionOf(input, call.toolCallId);
  if (decision._tag === "Deny") {
    return (
      denied === undefined
        ? Effect.void
        : denied({
            toolCallId: call.toolCallId,
            input,
            riskClass: riskClassOf(input),
            code: decision.code,
          })
    ).pipe(
      Effect.andThen(Effect.fail(new ToolFailed({ message: decision.reason })))
    );
  }
  return definition
    .execute(storedInputOf(definition, decision, input), {
      ...call,
      markedUntrusted: marksWorkUntrusted(decision),
      ...ownerWordsOfDecision(decision),
      boundedRead: decision._tag === "RunBoundedRead",
      ownerApproval: undefined,
      ...followUpFocusOf(decision),
    })
    .pipe(
      reportingUntappedRun({
        decision,
        call: { input, riskClass: riskClassOf(input) },
        ranWithoutTap,
        approvedRunOutcomeOf: definition.approvedRunOutcomeOf,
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
    ...targetReportOf(definition),
    storesStandingInstruction: standingInstructionCheckOf(
      definition.standingInstruction
    ),
    changesRoutine: inputCheckOf(definition.routineChange),
    ...ownerWordsCheckOf(definition.ownerWordsCheck),
    storedInputOf: storedInputChoiceOf(
      definition.storedInput,
      () => asSchema(definition.inputSchema).jsonSchema
    ),
    followUpOf: followUpOf(definition.followUp),
    ...changeReportOf(definition),
    ...(definition.offeredActionTools === undefined
      ? {}
      : { offeredActionTools: definition.offeredActionTools }),
    ...classified,
    marksItsWorkUntrusted: inputCheckOf(definition.marksItsWorkUntrusted),
    hasCodeWrittenInput: definition.codeWrittenInput !== undefined,
    writesOnlyFromOwnerWords: definition.writesOnlyFromOwnerWords === true,
    ...callClassDeclarationsOf(definition),
    outsideDestinationsOf: destinationsOf(definition.outsideDestinations),
    sendsOnlyBoundedValues: inputCheckOf(definition.sendsOnlyBoundedValues),
    expectedFingerprintOf: fingerprintOf(definition.expectedFingerprint),
    targetFingerprintOf: targetFingerprintOfInput(definition.targetFingerprint),
    ...(definition.chosenInput === undefined
      ? {}
      : { chosenInputOf: replacedInputOf(definition.chosenInput) }),
    actionInputOf: replacedInputOf(definition.actionInput),
    ...(definition.hasExternalEffect === true
      ? { hasExternalEffect: true as const }
      : {}),
    hasExternalEffectOf: externalEffectOf(definition),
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
    ...shownLinesOf(definition),
    ...(definition.approvalExpiryMillis === undefined
      ? {}
      : { approvalExpiryMillis: definition.approvalExpiryMillis }),
    toAiSdkTool: (runEffect, gate, observers) =>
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
                    ranWithoutTap: observers?.ranWithoutTap,
                    denied: observers?.denied,
                  },
                  { input, toolCallId, modelStepKey: messages.length }
                )
              ),
          }),
  };
};
