import { asSchema, jsonSchema } from "ai";
import type { FlexibleSchema, JSONSchema7, JSONValue } from "ai";
import { Effect, Result, Schema } from "effect";
import type { Option } from "effect";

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
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { ScriptRunTrace } from "../code-mode/script-run-trace.ts";
import { changeReportOf } from "../receipt/tool-change.ts";
import type { ChangeReport } from "../receipt/tool-change.ts";
import type { NestedCalls } from "./call-runner.ts";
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
import { browseRequestCheckOf, readUrlOfInput } from "./input-read-urls.ts";
import type { InputBrowseRequest, InputReadUrl } from "./input-read-urls.ts";
import type { ScriptReadSink } from "./script-read.ts";
import { storedInputChoiceOf } from "./stored-input.ts";
import type { InputStored } from "./stored-input.ts";
import { targetReportOf } from "./target-report.ts";
import type { TargetReport } from "./target-report.ts";
import { abilityOf } from "./tool-ability.ts";
import type { ToolAbility } from "./tool-ability.ts";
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
  readonly turnIsUntrusted?: () => boolean;
  readonly nestedCalls?: NestedCalls;
  readonly turnTrust?: TurnTrust;
}

export type AllowedDecision = Exclude<GateDecision, { readonly _tag: "Deny" }>;

export interface ModelCallRun {
  readonly input: unknown;
  readonly toolCallId: string;
  readonly modelStepKey: number;
  readonly scriptRead?: ScriptReadSink;
}

export type InputValidation =
  | { readonly success: true; readonly value: unknown }
  | { readonly success: false; readonly error: Error };

export type ValidateInput = (
  input: unknown
) => InputValidation | PromiseLike<InputValidation>;

export interface AgentTool
  extends GatedTool, ChangeReport, ShownLines, TargetReport {
  readonly description: string;
  readonly ability?: ToolAbility;
  readonly deferred?: true;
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
  readonly scriptRunOf?: (toolCallId: string) => ScriptRunTrace | undefined;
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
  readonly runAllowed: (
    decision: AllowedDecision,
    call: ModelCallRun,
    observers: RunObservers
  ) => Effect.Effect<unknown, ToolFailed>;
  readonly validateInput: ValidateInput;
  readonly refusalOfInput?: (
    input: unknown
  ) => Effect.Effect<Option.Option<string>>;
  readonly endsModelLoop?: true;
}

export type AgentTools = Readonly<Record<string, AgentTool>>;

export const NoToolInput = Schema.Record(Schema.String, Schema.Never);

export const effectInputSchema = <Input>(
  schema: Schema.Codec<Input, unknown>,
  shownSchema: Schema.Top = schema
): FlexibleSchema<Input> =>
  jsonSchema<Input>(
    Schema.toJsonSchemaDocument(shownSchema).schema as JSONSchema7,
    {
      validate: (value) =>
        Result.match(Schema.decodeUnknownResult(schema)(value), {
          onSuccess: (decoded) => ({ success: true, value: decoded }),
          onFailure: (issue) => ({
            success: false,
            error: new Error(String(issue)),
          }),
        }),
    }
  );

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

export const noReadUrl = readUrlOfInput<unknown>(undefined);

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
    readonly ability?: ToolAbility;
    readonly targetLabelOf?: TargetReport["targetLabelOf"];
    readonly inputSchema: FlexibleSchema<Input>;
    readonly outsideDestinations?: InputDestinations<Input>;
    readonly sendsOnlyBoundedValues?: InputCheck<Input>;
    readonly privateAddition?: InputCheck<Input>;
    readonly readUrl?: InputReadUrl<Input>;
    readonly browseRequest?: InputBrowseRequest<Input>;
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

export const inputValidationOf =
  <Input>(schema: FlexibleSchema<Input>): ValidateInput =>
  (input) =>
    asSchema(schema).validate?.(input) ?? { success: true, value: input };

const unvalidatedInputIssue = "The input could not be read";

export const decodedInput = <Input>(
  schema: FlexibleSchema<Input>,
  input: unknown
) =>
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
              ownAccountRead: false,
              ownerApproval,
            })
          )
        );

const runAllowedOf =
  <Input, Output>(
    definition: AgentToolDefinition<Input, Output>,
    { callClassOf }: CallClassified
  ) =>
  (
    decision: AllowedDecision,
    { input: runInput, ...call }: ModelCallRun,
    { ranWithoutTap, turnIsUntrusted, nestedCalls, turnTrust }: RunObservers
  ) => {
    const input = runInput as Input;
    return definition
      .execute(storedInputOf(definition, decision, input), {
        ...call,
        markedUntrusted: marksWorkUntrusted(
          decision,
          turnIsUntrusted?.() === true
        ),
        ...ownerWordsOfDecision(decision),
        boundedRead: decision._tag === "RunBoundedRead",
        ownAccountRead: decision._tag === "RunOwnAccountRead",
        ownerApproval: undefined,
        ...(decision._tag === "RunGranted" ? { granted: true as const } : {}),
        ...followUpFocusOf(decision),
        ...(nestedCalls === undefined ? {} : { nestedCalls }),
        ...(turnTrust === undefined ? {} : { turnTrust }),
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
    ...abilityOf(definition),
    inputJsonSchema: () => asSchema(definition.inputSchema).jsonSchema,
    executeApproved: executeApprovedOf(definition, classified),
    runAllowed: runAllowedOf(definition, classified),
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
    isPrivateAddition: inputCheckOf(definition.privateAddition),
    readUrlOf: readUrlOfInput(definition.readUrl),
    ...browseRequestCheckOf(definition.browseRequest),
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
    validateInput: inputValidationOf(definition.inputSchema),
  };
};
