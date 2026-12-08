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
  ShownLineDefinitions,
  ShownLines,
} from "../approval/approval-summary.ts";
import { callClassified } from "../approval/call-class.ts";
import type {
  CallClassified,
  InputOwnerTap,
  OwnerTap,
} from "../approval/call-class.ts";
import type { DecidingValuesOf } from "../approval/deciding-values.ts";
import type { CallGrant } from "../approval/grant.ts";
import { standingInstructionCheckOf } from "../approval/standing-instruction.ts";
import type { InputStandingInstruction } from "../approval/standing-instruction.ts";
import { targetFingerprintOfInput } from "../approval/target-fingerprint.ts";
import type { TargetFingerprintOf } from "../approval/target-fingerprint.ts";
import { blockedCallReason } from "../approval/tool-gate.ts";
import type { GateDecision, GatedTool } from "../approval/tool-gate.ts";
import { changeReportOf } from "../receipt/tool-change.ts";
import type { ChangeReport } from "../receipt/tool-change.ts";
import { blockedAiSdkTool } from "./blocked-ai-sdk-tool.ts";
import type { DeniedRunObserver } from "./denied-run.ts";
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
  ownerValuesNeededCheckOf,
  ownerWordsOfDecision,
} from "./input-owner-words.ts";
import type { InputOwnerValuesNeeded } from "./input-owner-words.ts";
import type { RunToolEffect } from "./run-tool-effect.ts";
import { storedInputChoiceOf } from "./stored-input.ts";
import type { InputStored } from "./stored-input.ts";
import { targetReportOf } from "./target-report.ts";
import type { TargetReport } from "./target-report.ts";
import type { ToolApproval } from "./tool-approval-declaration.ts";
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
  readonly turnIsUntrusted?: () => boolean;
}

export interface AgentTool
  extends GatedTool, ChangeReport, ShownLines, TargetReport {
  readonly description: string;
  readonly isUndoable: (input: unknown) => boolean;
  readonly inputJsonSchema: InputJsonSchema;
  readonly grantOf: (input: unknown) => CallGrant | undefined;
  readonly approvalSummaryOf: ApprovalSummaryOf;
  readonly actionSummaryOf: ApprovalSummaryOf;
  readonly approvalExpiryMillis?: number;
  readonly decidingValuesOf?: DecidingValuesOf<unknown>;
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

const decidingValuesCheckOf = <Input>(
  schema: FlexibleSchema<Input>,
  decidingValues: DecidingValuesOf<Input> | undefined
) =>
  decidingValues === undefined
    ? {}
    : {
        decidingValuesOf: (input: unknown) =>
          decodedInput(schema, input).pipe(Effect.flatMap(decidingValues)),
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

export interface InputGrant<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => CallGrant | undefined;
}

const grantOfInput =
  <Input>(grant: InputGrant<Input> | undefined) =>
  (input: unknown) =>
    grant !== undefined && grant.isInput(input) ? grant.of(input) : undefined;

export const noGrant = grantOfInput<unknown>(undefined);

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

export type { ToolApproval };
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
  ShownLineDefinitions<Input> & {
    readonly ownerTap?: OwnerTap;
    readonly ownerTapOfInput?: InputOwnerTap<Input>;
    readonly description: string;
    readonly targetLabelOf?: TargetReport["targetLabelOf"];
    readonly inputSchema: FlexibleSchema<Input>;
    readonly outsideDestinations?: InputDestinations<Input>;
    readonly sendsOnlyBoundedValues?: InputCheck<Input>;
    readonly storedInput?: InputStored<Input>;
    readonly grant?: InputGrant<Input>;
    readonly expectedFingerprint?: InputFingerprint<Input>;
    readonly chosenInput?: InputChoice<Input>;
    readonly actionInput?: InputChoice<Input>;
    readonly followUp?: InputFollowUp<Input>;
    readonly hasExternalEffect?: true;
    readonly externalEffectOfInput?: InputExternalEffect<Input>;
    readonly undoable?: InputCheck<Input>;
    readonly ownerValuesNeeded?: InputOwnerValuesNeeded<Input>;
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
    { callClassOf }: CallClassified
  ) =>
  (frozenInput: unknown, { toolCallId, ...ownerApproval }: ApprovedCall) =>
    callClassOf(frozenInput) === "Blocked"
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

interface RunGate extends Pick<CallClassified, "callClassOf"> {
  readonly decisionOf: ToolInputGate;
  readonly ranWithoutTap: UntappedRunObserver | undefined;
  readonly denied: DeniedRunObserver | undefined;
  readonly turnIsUntrusted: (() => boolean) | undefined;
}

const gatedRun = <Input, Output>(
  definition: AgentToolDefinition<Input, Output>,
  { decisionOf, callClassOf, ranWithoutTap, denied, turnIsUntrusted }: RunGate,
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
            callClass: callClassOf(input),
            code: decision.code,
          })
    ).pipe(
      Effect.andThen(Effect.fail(new ToolFailed({ message: decision.reason })))
    );
  }
  return definition
    .execute(storedInputOf(definition, decision, input), {
      ...call,
      markedUntrusted: marksWorkUntrusted(
        decision,
        turnIsUntrusted?.() === true
      ),
      ...ownerWordsOfDecision(decision),
      boundedRead: decision._tag === "RunBoundedRead",
      ownerApproval: undefined,
      ...(decision._tag === "RunGranted" ? { granted: true as const } : {}),
      ...followUpFocusOf(decision),
    })
    .pipe(
      reportingUntappedRun({
        decision,
        call: { input, callClass: callClassOf(input) },
        ranWithoutTap,
        approvedRunOutcomeOf: definition.approvedRunOutcomeOf,
      })
    );
};

export const agentTool = <Input, Output>(
  definition: AgentToolDefinition<Input, Output>
): AgentTool => {
  const classified = callClassified(definition);
  return {
    description: definition.description,
    inputJsonSchema: () => asSchema(definition.inputSchema).jsonSchema,
    executeApproved: executeApprovedOf(definition, classified),
    decodedInputOf: (input) => decodedInput(definition.inputSchema, input),
    ...decidingValuesCheckOf(definition.inputSchema, definition.decidingValues),
    isUndoable: inputCheckOf(definition.undoable),
    ...targetReportOf(definition),
    storesStandingInstruction: standingInstructionCheckOf(
      definition.standingInstruction
    ),
    ownerValuesNeededOf: ownerValuesNeededCheckOf(definition.ownerValuesNeeded),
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
    outsideDestinationsOf: destinationsOf(definition.outsideDestinations),
    sendsOnlyBoundedValues: inputCheckOf(definition.sendsOnlyBoundedValues),
    grantOf: grantOfInput(definition.grant),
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
      definition.callClass === "Blocked"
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
                    callClassOf: classified.callClassOf,
                    ranWithoutTap: observers?.ranWithoutTap,
                    denied: observers?.denied,
                    turnIsUntrusted: observers?.turnIsUntrusted,
                  },
                  { input, toolCallId, modelStepKey: messages.length }
                )
              ),
          }),
  };
};
