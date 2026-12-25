import type { JSONValue } from "ai";
import { Cause, Effect, Option, Schema } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import type {
  InputCodeCard,
  InputOwnerSummary,
  InputShortLine,
  ShownLineDefinitions,
} from "../approval/approval-summary.ts";
import type { BrowseRequest } from "../approval/browse-request.ts";
import type { OwnerTap } from "../approval/call-class.ts";
import type { InputCodeOffer } from "../approval/code-offer.ts";
import type { CallGrant } from "../approval/grant.ts";
import type { ReadUrl } from "../approval/tool-gate.ts";
import {
  agentTool,
  effectInputSchema,
  ToolFailed,
} from "../model-gateway/agent-tool.ts";
import type {
  AgentTool,
  HelpWithInvalidInput,
  ToolCall,
} from "../model-gateway/agent-tool.ts";
import type { InputFollowUp } from "../model-gateway/input-follow-up.ts";
import { abilityOf } from "../model-gateway/tool-ability.ts";
import type { ToolAbility } from "../model-gateway/tool-ability.ts";
import type {
  DoneItem,
  FixTarget,
  SavedItem,
  UndoneItem,
} from "../receipt/tool-change.ts";
import type { Redactor } from "../tracing/redactor.ts";
import { approvalOf, ownerTapDeclarationsOf } from "./recorded-approval.ts";
import type { RecordedToolApproval } from "./recorded-approval.ts";
import { changeReportOf } from "./recorded-change-report.ts";
import type { RecordedChangeDeclarations } from "./recorded-change-report.ts";
import { inputChecksOf } from "./recorded-input-checks.ts";
import type { RecordedWriteDeclarations } from "./recorded-input-checks.ts";
import { recordedWorkOf, targetLabelReportOf } from "./recorded-work.ts";
import { redactedLabelOf } from "./redacted-label.ts";
import type { TurnProgress } from "./turn-progress.ts";

export type WorkCall = Pick<
  ToolCall,
  | "toolCallId"
  | "markedUntrusted"
  | "ownerWords"
  | "boundedRead"
  | "ownAccountRead"
  | "ownerApproval"
  | "followUpFocus"
  | "granted"
  | "nestedCalls"
  | "modelStepKey"
  | "scriptRead"
  | "turnTrust"
>;

export interface RecordedToolServices {
  readonly eventId: string;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

export type RecordedToolDefinition<
  Input extends JSONValue,
  Output extends JSONValue,
  Failure,
  Target = Input,
> = RecordedToolApproval<Input, Output, Failure, Target> &
  RecordedWriteDeclarations<Input> &
  RecordedChangeDeclarations<Input> & {
    readonly ownerTap?: OwnerTap;
    readonly ownerTapOfInput?: (input: Input) => OwnerTap | undefined;
    readonly name: string;
    readonly description: string;
    readonly ability?: ToolAbility;
    readonly inputSchema: Schema.Codec<Input, unknown>;
    readonly shownInputSchema?: Schema.Top;
    readonly helpWithInvalidInput?: HelpWithInvalidInput;
    readonly failureMessage: string | ((cause: Cause.Cause<unknown>) => string);
    readonly afterFailure?: (
      cause: Cause.Cause<unknown>
    ) => Effect.Effect<void>;
    readonly recordedInput?: (input: Input) => JSONValue;
    readonly outsideDestinationsOf?: (input: Input) => readonly string[];
    readonly sendsOnlyBoundedValues?: (input: Input) => boolean;
    readonly isPrivateAddition?: (input: Input) => boolean;
    readonly readUrlOf?: (input: Input) => ReadUrl;
    readonly browseRequestOf?: (input: Input) => BrowseRequest;
    readonly storedInputOf?: (input: Input) => JSONValue;
    readonly grantOf?: (input: Input) => CallGrant | undefined;
    readonly expectedFingerprintOf?: (input: Input) => string | undefined;
    readonly chosenInputOf?: (input: Input) => Effect.Effect<Input, ToolFailed>;
    readonly actionInputOf?: (input: Input) => Effect.Effect<Input, ToolFailed>;
    readonly ownerSummaryOf?: InputOwnerSummary<Input>["of"];
    readonly shortLineOf?: InputShortLine<Input>["of"];
    readonly codeCardOf?: InputCodeCard<Input>["of"];
    readonly codeOfferOf?: InputCodeOffer<Input>["of"];
    readonly followUp?: InputFollowUp<Input>;
    readonly hasExternalEffect?: true;
    readonly hasExternalEffectOf?: (input: Input) => Effect.Effect<boolean>;
    readonly runsOutsideTransaction?: true;
    readonly approvedRunOutcomeOf?: (output: Output) => ApprovalRunOutcome;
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
        recordNamesOf: (input: unknown) =>
          Schema.is(inputSchema)(input)
            ? (fixTarget.recordNamesOf?.(input) ?? [])
            : [],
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

const shownLineDefinitionsOf = <Input extends JSONValue>({
  inputSchema,
  ownerSummaryOf,
  shortLineOf,
  codeCardOf,
  codeOfferOf,
}: {
  readonly inputSchema: Schema.Codec<Input, unknown>;
  readonly ownerSummaryOf?: InputOwnerSummary<Input>["of"] | undefined;
  readonly shortLineOf?: InputShortLine<Input>["of"] | undefined;
  readonly codeCardOf?: InputCodeCard<Input>["of"] | undefined;
  readonly codeOfferOf?: InputCodeOffer<Input>["of"] | undefined;
}): ShownLineDefinitions<Input> => ({
  ...(codeCardOf === undefined
    ? {}
    : { codeCard: { isInput: Schema.is(inputSchema), of: codeCardOf } }),
  ...(codeOfferOf === undefined
    ? {}
    : { codeOffer: { isInput: Schema.is(inputSchema), of: codeOfferOf } }),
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
    ...abilityOf(definition),
    ...approvalOf(definition),
    ...(definition.followUp === undefined
      ? {}
      : { followUp: definition.followUp }),
    ...(definition.hasExternalEffect === true
      ? { hasExternalEffect: true as const }
      : {}),
    ...(definition.approvedRunOutcomeOf === undefined
      ? {}
      : { approvedRunOutcomeOf: definition.approvedRunOutcomeOf }),
    ...ownerTapDeclarationsOf(definition),
    ...changeReportOf(definition),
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
    ...(definition.isPrivateAddition === undefined
      ? {}
      : {
          privateAddition: {
            isInput: Schema.is(definition.inputSchema),
            holds: definition.isPrivateAddition,
          },
        }),
    ...(definition.readUrlOf === undefined
      ? {}
      : {
          readUrl: {
            isInput: Schema.is(definition.inputSchema),
            of: definition.readUrlOf,
          },
        }),
    ...(definition.browseRequestOf === undefined
      ? {}
      : {
          browseRequest: {
            isInput: Schema.is(definition.inputSchema),
            of: definition.browseRequestOf,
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
    ...(definition.grantOf === undefined
      ? {}
      : {
          grant: {
            isInput: Schema.is(definition.inputSchema),
            of: definition.grantOf,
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
    inputSchema: effectInputSchema(
      definition.inputSchema,
      definition.shownInputSchema
    ),
    ...(definition.helpWithInvalidInput === undefined
      ? {}
      : { helpWithInvalidInput: definition.helpWithInvalidInput }),
    execute: Effect.fnUntraced(
      function* recordedToolEffect(
        input,
        { toolCallId, modelStepKey, ...workCall }
      ) {
        if (workCall.scriptRead !== undefined) {
          return yield* recordedWorkOf(definition, input, {
            ...workCall,
            toolCallId,
            modelStepKey,
            keepTargetLabel: () => Effect.void,
          });
        }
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
              modelStepKey,
              keepTargetLabel: (label) =>
                progress.keepTargetLabel(
                  eventId,
                  toolCallId,
                  redactedLabelOf(redactor, label)
                ),
            }),
            {
              runsOutsideTransaction:
                hasExternalEffect || definition.runsOutsideTransaction === true,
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
                .pipe(
                  Effect.andThen(
                    definition.afterFailure?.(cause) ?? Effect.void
                  ),
                  Effect.andThen(Effect.fail(failure))
                );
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
