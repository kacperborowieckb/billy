import type { JSONValue } from "ai";
import { Cause, Effect, Option, Schema } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import type {
  InputCodeCard,
  InputOwnerSummary,
  InputShortLine,
  ShownLineDefinitions,
} from "../approval/approval-summary.ts";
import type { RiskClass } from "../approval/risk-class.ts";
import { fingerprintOfOptionalState } from "../approval/target-fingerprint.ts";
import {
  agentTool,
  effectInputSchema,
  ToolFailed,
} from "../model-gateway/agent-tool.ts";
import type {
  AgentTool,
  ToolApproval,
  ToolCall,
} from "../model-gateway/agent-tool.ts";
import type { InputFollowUp } from "../model-gateway/input-follow-up.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import { changeOfDeclared } from "../receipt/tool-change.ts";
import type {
  ChangeResult,
  DeclaredChange,
  DoneItem,
  FixTarget,
  SavedItem,
  UndoneItem,
} from "../receipt/tool-change.ts";
import type { Redactor } from "../tracing/redactor.ts";
import { recordedCallClassOf } from "./recorded-call-class.ts";
import type { RecordedCallClass } from "./recorded-call-class.ts";
import { inputChecksOf } from "./recorded-input-checks.ts";
import { recordedOwnerWordsCheckOf } from "./recorded-owner-words.ts";
import type { RecordedOwnerWords } from "./recorded-owner-words.ts";
import { recordedWorkOf, targetLabelReportOf } from "./recorded-work.ts";
import type { TurnProgress } from "./turn-progress.ts";

export type WorkCall = Pick<
  ToolCall,
  | "toolCallId"
  | "markedUntrusted"
  | "ownerWords"
  | "boundedRead"
  | "ownerApproval"
  | "followUpFocus"
>;

export interface RecordedToolServices {
  readonly eventId: string;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

export type RecordedToolApproval<Input, Output, Failure, Target> =
  | {
      readonly riskClass: "read";
      readonly riskClassOfInput?: undefined;
      readonly resolve?: undefined;
      readonly approvalSummary?: undefined;
      readonly actionSummary?: undefined;
      readonly targetState?: undefined;
      readonly targetLabel?: undefined;
      readonly change?: undefined;
      readonly work: (
        input: Input,
        call: WorkCall
      ) => Effect.Effect<Output, Failure>;
    }
  | {
      readonly riskClass: RiskClass;
      readonly riskClassOfInput?: (input: Input) => RiskClass;
      readonly resolve: (input: Input) => Effect.Effect<Target, ToolFailed>;
      readonly approvalSummary: (target: Target) => string;
      readonly actionSummary?: (target: Target) => string;
      readonly targetState?: (target: Target) => JSONValue | undefined;
      readonly targetLabel?: (target: Target) => TargetLabel;
      readonly change: DeclaredChange<Input>;
      readonly work: (
        target: Target,
        call: WorkCall
      ) => Effect.Effect<Output, Failure>;
    };

export type RecordedToolDefinition<
  Input extends JSONValue,
  Output extends JSONValue,
  Failure,
  Target = Input,
> = RecordedToolApproval<Input, Output, Failure, Target> &
  RecordedCallClass<Input> & {
    readonly name: string;
    readonly description: string;
    readonly inputSchema: Schema.Codec<Input, unknown>;
    readonly failureMessage: string | ((cause: Cause.Cause<unknown>) => string);
    readonly recordedInput?: (input: Input) => JSONValue;
    readonly marksItsWorkUntrusted?: (input: Input) => boolean;
    readonly outsideDestinationsOf?: (input: Input) => readonly string[];
    readonly sendsOnlyBoundedValues?: (input: Input) => boolean;
    readonly storedInputOf?: (input: Input) => JSONValue;
    readonly expectedFingerprintOf?: (input: Input) => string | undefined;
    readonly chosenInputOf?: (input: Input) => Effect.Effect<Input, ToolFailed>;
    readonly actionInputOf?: (input: Input) => Effect.Effect<Input, ToolFailed>;
    readonly ownerSummaryOf?: InputOwnerSummary<Input>["of"];
    readonly shortLineOf?: InputShortLine<Input>["of"];
    readonly codeCardOf?: InputCodeCard<Input>["of"];
    readonly codeWrittenInput?: (input: Input) => Input;
    readonly followUp?: InputFollowUp<Input>;
    readonly hasExternalEffect?: true;
    readonly hasExternalEffectOf?: (input: Input) => Effect.Effect<boolean>;
    readonly undoable?: (input: Input) => boolean;
    readonly changesRoutine?: (input: Input) => boolean;
    readonly ownerWords?: RecordedOwnerWords<Input, Target>;
    readonly storesStandingInstruction?: (input: Input) => boolean;
    readonly approvedRunOutcomeOf?: (output: Output) => ApprovalRunOutcome;
    readonly namesOnlyDeniedCalls?: true;
    readonly changeResultOf?: (output: unknown) => ChangeResult;
    readonly savedItemsOf?: (output: unknown) => readonly SavedItem[];
    readonly doneItemOf?: (output: unknown) => DoneItem | undefined;
    readonly fixTarget?: FixTarget<Input>;
    readonly createsNew?: true;
    readonly recordsOf?: (input: Input) => readonly string[];
    readonly undoneItemsOf?: (output: unknown) => readonly UndoneItem[];
  };

const fixTargetReportOf = <Input>({
  fixTarget,
  createsNew,
  inputSchema,
}: {
  readonly fixTarget?: FixTarget<Input> | undefined;
  readonly createsNew?: true | undefined;
  readonly inputSchema: Schema.Codec<Input, unknown>;
}) => ({
  ...(createsNew === undefined ? {} : { createsNew }),
  ...(fixTarget === undefined
    ? {}
    : {
        isMissingTarget: fixTarget.isMiss,
        fixesEveryTry: fixTarget.coversEveryTry === true,
        fixTargetOf: (input: unknown) =>
          Schema.is(inputSchema)(input) ? fixTarget.keyOf(input) : undefined,
      }),
});

export const unconfirmedToolMessage =
  "It is not confirmed that this call ran. Tell the Owner that you cannot confirm it, and never say that it is done.";

export const isUnconfirmedToolMessage = (message: string) =>
  message.startsWith(unconfirmedToolMessage);

const toolFailedFrom =
  (
    failureMessage: string | ((cause: Cause.Cause<unknown>) => string),
    hasExternalEffect: boolean
  ) =>
  (cause: Cause.Cause<unknown>) =>
    Cause.findErrorOption(cause).pipe(
      Option.filter((error) => error instanceof ToolFailed),
      Option.getOrElse(() =>
        hasExternalEffect
          ? new ToolFailed({
              message: unconfirmedToolMessage,
              unconfirmed: true,
            })
          : new ToolFailed({
              message:
                typeof failureMessage === "string"
                  ? failureMessage
                  : failureMessage(cause),
            })
      )
    );

const approvalOf = <
  Input extends JSONValue,
  Output extends JSONValue,
  Failure,
  Target,
>(
  definition: RecordedToolApproval<Input, Output, Failure, Target> & {
    readonly inputSchema: Schema.Codec<Input, unknown>;
  }
): ToolApproval<Input> => {
  const isInput = Schema.is(definition.inputSchema);
  if (definition.approvalSummary === undefined) {
    return { riskClass: definition.riskClass };
  }
  const { resolve, approvalSummary, actionSummary, targetState } = definition;
  const summaryOf = (textOf: (target: Target) => string) => ({
    isInput,
    of: (input: Input) => resolve(input).pipe(Effect.map(textOf)),
  });
  return {
    riskClass: definition.riskClass,
    ...(definition.riskClassOfInput === undefined
      ? {}
      : {
          riskClassOfInput: { isInput, of: definition.riskClassOfInput },
        }),
    approvalSummary: summaryOf(approvalSummary),
    ...(actionSummary === undefined
      ? {}
      : { actionSummary: summaryOf(actionSummary) }),
    ...(targetState === undefined
      ? {}
      : {
          targetFingerprint: {
            isInput,
            of: (input: Input) =>
              resolve(input).pipe(
                Effect.flatMap((target) =>
                  fingerprintOfOptionalState(targetState(target))
                )
              ),
          },
        }),
  };
};

const shownLineDefinitionsOf = <Input extends JSONValue>({
  inputSchema,
  ownerSummaryOf,
  shortLineOf,
  codeCardOf,
}: {
  readonly inputSchema: Schema.Codec<Input, unknown>;
  readonly ownerSummaryOf?: InputOwnerSummary<Input>["of"] | undefined;
  readonly shortLineOf?: InputShortLine<Input>["of"] | undefined;
  readonly codeCardOf?: InputCodeCard<Input>["of"] | undefined;
}): ShownLineDefinitions<Input> => ({
  ...(codeCardOf === undefined
    ? {}
    : { codeCard: { isInput: Schema.is(inputSchema), of: codeCardOf } }),
  ...(ownerSummaryOf === undefined
    ? {}
    : {
        ownerSummary: { isInput: Schema.is(inputSchema), of: ownerSummaryOf },
      }),
  ...(shortLineOf === undefined
    ? {}
    : { shortLine: { isInput: Schema.is(inputSchema), of: shortLineOf } }),
});

export const recordedTool = <
  Input extends JSONValue,
  Output extends JSONValue,
  Failure,
  Target = Input,
>(
  { eventId, progress, redactor }: RecordedToolServices,
  definition: RecordedToolDefinition<Input, Output, Failure, Target>
): AgentTool =>
  agentTool({
    description: definition.description,
    ...approvalOf(definition),
    ...(definition.codeWrittenInput === undefined
      ? {}
      : { codeWrittenInput: definition.codeWrittenInput }),
    ...(definition.followUp === undefined
      ? {}
      : { followUp: definition.followUp }),
    ...(definition.hasExternalEffect === true
      ? { hasExternalEffect: true as const }
      : {}),
    ...(definition.approvedRunOutcomeOf === undefined
      ? {}
      : { approvedRunOutcomeOf: definition.approvedRunOutcomeOf }),
    ...recordedCallClassOf(definition),
    ...(definition.change === undefined
      ? {}
      : {
          changeOf: changeOfDeclared(
            definition.change,
            Schema.is(definition.inputSchema)
          ),
        }),
    namesOnlyDeniedCalls: definition.namesOnlyDeniedCalls === true,
    ...(definition.changeResultOf === undefined
      ? {}
      : { changeResultOf: definition.changeResultOf }),
    ...(definition.savedItemsOf === undefined
      ? {}
      : { savedItemsOf: definition.savedItemsOf }),
    ...fixTargetReportOf(definition),
    ...targetLabelReportOf(definition),
    ...(definition.recordsOf === undefined
      ? {}
      : {
          recordsOf: (input: unknown) =>
            Schema.is(definition.inputSchema)(input)
              ? (definition.recordsOf?.(input) ?? [])
              : [],
        }),
    ...(definition.doneItemOf === undefined
      ? {}
      : { doneItemOf: definition.doneItemOf }),
    ...(definition.undoneItemsOf === undefined
      ? {}
      : { undoneItemsOf: definition.undoneItemsOf }),
    ...inputChecksOf(definition),
    ...recordedOwnerWordsCheckOf(definition),
    ...(definition.outsideDestinationsOf === undefined
      ? {}
      : {
          outsideDestinations: {
            isInput: Schema.is(definition.inputSchema),
            of: definition.outsideDestinationsOf,
          },
        }),
    ...(definition.sendsOnlyBoundedValues === undefined
      ? {}
      : {
          sendsOnlyBoundedValues: {
            isInput: Schema.is(definition.inputSchema),
            holds: definition.sendsOnlyBoundedValues,
          },
        }),
    ...(definition.storedInputOf === undefined
      ? {}
      : {
          storedInput: {
            isInput: Schema.is(definition.inputSchema),
            of: definition.storedInputOf,
          },
        }),
    ...(definition.expectedFingerprintOf === undefined
      ? {}
      : {
          expectedFingerprint: {
            isInput: Schema.is(definition.inputSchema),
            of: definition.expectedFingerprintOf,
          },
        }),
    ...(definition.chosenInputOf === undefined
      ? {}
      : {
          chosenInput: {
            isInput: Schema.is(definition.inputSchema),
            of: definition.chosenInputOf,
          },
        }),
    ...(definition.actionInputOf === undefined
      ? {}
      : {
          actionInput: {
            isInput: Schema.is(definition.inputSchema),
            of: definition.actionInputOf,
          },
        }),
    ...shownLineDefinitionsOf(definition),
    inputSchema: effectInputSchema(definition.inputSchema),
    execute: Effect.fnUntraced(
      function* recordedToolEffect(
        input,
        { toolCallId, modelStepKey, ...workCall }
      ) {
        yield* progress.markModelStep(eventId, modelStepKey);
        const call = {
          eventId,
          toolCallId,
          toolName: definition.name,
          input: definition.recordedInput?.(input) ?? input,
          redactor,
        };
        const hasExternalEffect =
          definition.hasExternalEffect === true ||
          (definition.hasExternalEffectOf !== undefined &&
            (yield* definition.hasExternalEffectOf(input)));
        return yield* progress
          .recordingToolCall(
            call,
            recordedWorkOf(definition, input, {
              ...workCall,
              toolCallId,
              keepTargetLabel: (label) =>
                progress.keepTargetLabel(
                  eventId,
                  toolCallId,
                  redactor.redact(label)
                ),
            }),
            {
              runsOutsideTransaction: hasExternalEffect,
            }
          )
          .pipe(
            Effect.catchCause((cause) => {
              const failure = toolFailedFrom(
                definition.failureMessage,
                hasExternalEffect
              )(cause);
              return progress
                .recordFailedToolCall(call, failure.message)
                .pipe(Effect.andThen(Effect.fail(failure)));
            })
          );
      },
      Effect.catchCause((cause) =>
        Effect.fail(
          toolFailedFrom(
            definition.failureMessage,
            definition.hasExternalEffect === true
          )(cause)
        )
      )
    ),
  });
