import { Data, DateTime, Duration, Effect, Option } from "effect";

import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import type { TrustLevel } from "../notes/note.ts";
import { Redactor } from "../tracing/redactor.ts";
import type { ApprovalOrigin } from "./approval-origin.ts";
import { fitsOneApprovalRow } from "./approval-summary.ts";
import type {
  ApprovalSummaryOf,
  CodeCard,
  OwnerSummaryAccess,
} from "./approval-summary.ts";
import { Grants } from "./grants.ts";
import { mayReadDestinations } from "./outside-destinations.ts";
import {
  isPendingApprovalId,
  pendingApprovalIdLength,
} from "./pending-approval-id.ts";
import { PendingApprovals } from "./pending-approvals.ts";
import type { DraftApproval } from "./pending-approvals.ts";

const waitingForApprovalOpening =
  "This call did not run. It waits for the Owner's Approval, id ";

const approvalWaits =
  "The Owner gets buttons with your reply, one set for all the calls of this run that wait. Tell the Owner what waits for their Approval, and never say that it is done.";

const proposalWaits =
  "It is your Proposal: the Owner gets its button after your reply, and nothing runs before a tap. Tell the Owner what you offer, and never say that it is done.";

export const waitingForApprovalOutput = ({
  pendingApprovalId,
  proposal,
}: Pick<DraftApproval, "pendingApprovalId" | "proposal">) =>
  `${waitingForApprovalOpening}${pendingApprovalId}. ${proposal === undefined ? approvalWaits : proposalWaits}`;

export const pendingApprovalIdOfOutput = (output: string) => {
  if (!output.startsWith(waitingForApprovalOpening)) {
    return;
  }
  const idStart = waitingForApprovalOpening.length;
  const id = output.slice(idStart, idStart + pendingApprovalIdLength);
  return isPendingApprovalId(id) ? id : undefined;
};

export const operatorSecretRefusal =
  "This call holds a secret of the Operator, so it cannot wait for the Owner's Approval, and it did not run. Tell the Owner that you could not do it.";

export const approvalUnavailableRefusal =
  "This call needs the Owner's Approval, which this Turn cannot ask for, so it did not run. Tell the Owner that you could not do it.";

export const proposalLimitText =
  "does not wait for Approval: one message can offer at most";

export const proposalLimitRefusal = (limit: number) =>
  `This call did not run, and it ${proposalLimitText} ${limit} changes. Do not try it again. Tell the Owner in your message what else you would change.`;

export const summaryTooLongRefusal =
  "This call is too long to show to the Owner for Approval, so it did not run. Tell the Owner that you could not do it, and ask for a shorter request.";

export const noSummaryRefusal =
  "This call cannot be shown to the Owner for Approval, so it did not run. Tell the Owner that you could not do it.";

export type DraftOutcome =
  | {
      readonly _tag: "Drafted";
      readonly draft: DraftApproval;
      readonly notice?: string;
    }
  | { readonly _tag: "Refused"; readonly reason: string };

export const waitingOutputOfDraft = ({
  draft,
  notice,
}: Extract<DraftOutcome, { readonly _tag: "Drafted" }>) =>
  [
    waitingForApprovalOutput(draft),
    ...(notice === undefined ? [] : [notice]),
  ].join(" ");

export type OwnerAsking = (
  call: ApprovalRequestedCall
) => Effect.Effect<DraftOutcome>;

export interface ApprovalDrafting {
  readonly turnEventId: string;
  readonly trustLevel: TrustLevel;
  readonly sourceConnections: readonly string[];
  readonly ownAccountsRead: readonly string[];
  readonly isFoundUrl: (url: string) => boolean;
  readonly ownerWords: string | undefined;
  readonly tools: AgentTools;
  readonly expiryMillis: number;
  readonly origin?: ApprovalOrigin | undefined;
}

export const holdsOperatorSecret = (
  redactor: Redactor["Service"],
  value: unknown
): boolean => {
  if (typeof value === "string") {
    return redactor.redact(value) !== value;
  }
  if (Array.isArray(value)) {
    return value.some((item) => holdsOperatorSecret(redactor, item));
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).some(
      ([key, item]) =>
        holdsOperatorSecret(redactor, key) ||
        holdsOperatorSecret(redactor, item)
    );
  }
  return false;
};

export class CallRefused extends Data.TaggedError("CallRefused")<{
  readonly reason: string;
}> {}

const callRefused = (reason: string) => new CallRefused({ reason });

export interface CheckableCall {
  readonly tool: AgentTool;
  readonly summaryOf: ApprovalSummaryOf;
  readonly input: unknown;
  readonly trustLevel: TrustLevel;
  readonly sourceConnections: readonly string[];
  readonly ownAccountsRead: readonly string[];
  readonly isFoundUrl: (url: string) => boolean;
}

export const shownAccessOf = ({
  tool,
  input,
  trustLevel,
  sourceConnections,
  ownAccountsRead,
  isFoundUrl,
}: Omit<CheckableCall, "summaryOf">): OwnerSummaryAccess => ({
  trustLevel,
  isFoundUrl,
  mayReachDestinations: mayReadDestinations({
    tool,
    input,
    readOutsideText: trustLevel === "untrusted",
    sourceConnections,
    ownAccountsRead,
  }),
});

export const checkedCallOf = Effect.fnUntraced(function* checkedCallOf({
  tool,
  summaryOf,
  input,
  trustLevel,
  sourceConnections,
  ownAccountsRead,
  isFoundUrl,
}: CheckableCall) {
  const redactor = yield* Redactor;
  if (holdsOperatorSecret(redactor, input)) {
    return yield* callRefused(operatorSecretRefusal);
  }
  const summary = yield* summaryOf(input).pipe(
    Effect.map(Option.getOrUndefined),
    Effect.mapError(({ message }) => callRefused(message))
  );
  if (summary === undefined) {
    return yield* callRefused(noSummaryRefusal);
  }
  const shownSummary = redactor.redact(summary);
  if (!fitsOneApprovalRow(shownSummary)) {
    return yield* callRefused(summaryTooLongRefusal);
  }
  const access = shownAccessOf({
    tool,
    input,
    trustLevel,
    sourceConnections,
    ownAccountsRead,
    isFoundUrl,
  });
  const ownerSummary = yield* tool
    .ownerSummaryOf(input, access)
    .pipe(
      Effect.map(Option.map((text) => redactor.redact(text))),
      Effect.map(Option.filter(fitsOneApprovalRow))
    );
  const shortLine = yield* tool
    .shortLineOf(input)
    .pipe(
      Effect.map(Option.map((text) => redactor.redact(text))),
      Effect.map(Option.filter(fitsOneApprovalRow))
    );
  const codeCard = yield* tool.codeCardOf(input, access).pipe(
    Effect.map(
      Option.map((card) => ({
        ...card,
        line: redactor.redact(card.line),
        details: redactor.redact(card.details),
      }))
    ),
    Effect.map(Option.filter(({ line }) => fitsOneApprovalRow(line))),
    Effect.mapError(({ message }) => callRefused(message))
  );
  const targetFingerprint = yield* tool
    .targetFingerprintOf(input)
    .pipe(Effect.mapError(({ message }) => callRefused(message)));
  return {
    summary: shownSummary,
    shortLine: Option.getOrUndefined(shortLine),
    ownerSummary: Option.getOrUndefined(ownerSummary),
    codeCard: Option.getOrUndefined(codeCard),
    expectedFingerprint: tool.expectedFingerprintOf(input),
    targetFingerprint: Option.getOrUndefined(targetFingerprint),
  };
});

const cardColumnsOf = (codeCard: CodeCard | undefined) =>
  codeCard === undefined
    ? {}
    : {
        ownerSummary: codeCard.line,
        ownerDetails: codeCard.details,
        answerLabels: codeCard.answerLabels,
      };

export const expiryInstantAfter = (millis: number) =>
  DateTime.now.pipe(
    Effect.map((now) => DateTime.addDuration(now, Duration.millis(millis)))
  );

const offeredGrantOf = Effect.fnUntraced(function* offeredGrantOf(
  tool: AgentTool,
  input: unknown,
  origin: ApprovalOrigin | undefined
) {
  const grant = tool.grantOf(input);
  if (
    grant === undefined ||
    (origin !== undefined && origin._tag !== "OwnerMessageBurst")
  ) {
    return;
  }
  const grants = yield* Grants;
  if (Option.isSome(yield* grants.covering(grant))) {
    return;
  }
  const redactor = yield* Redactor;
  return Option.getOrUndefined(
    Option.filter(
      yield* grant.offer,
      ({ words }) => !holdsOperatorSecret(redactor, words)
    )
  );
});

export const draftCallApproval = Effect.fnUntraced(
  function* draftCallApproval(
    {
      turnEventId,
      trustLevel,
      sourceConnections,
      ownAccountsRead,
      isFoundUrl,
      expiryMillis,
      origin,
    }: ApprovalDrafting,
    tool: AgentTool,
    call: ApprovalRequestedCall
  ) {
    const pendingApprovals = yield* PendingApprovals;
    const { codeCard, ...checked } = yield* checkedCallOf({
      tool,
      summaryOf: tool.approvalSummaryOf,
      input: call.input,
      trustLevel,
      sourceConnections,
      ownAccountsRead,
      isFoundUrl,
    });
    const grant = yield* offeredGrantOf(tool, call.input, origin);
    const draft = yield* pendingApprovals.draft({
      ...checked,
      ...(codeCard?.runs === undefined ? {} : { targetFingerprint: undefined }),
      grant,
      ...cardColumnsOf(codeCard),
      turnEventId,
      toolCallId: call.callId,
      toolName: codeCard?.runs?.toolName ?? call.name,
      frozenInput: codeCard?.runs?.input ?? call.input,
      callClass: tool.callClassOf(call.input),
      reviewerReason: call.reviewerReason,
      trustLevel,
      origin,
      expiresAt: yield* expiryInstantAfter(
        tool.approvalExpiryMillis ?? expiryMillis
      ),
    });
    return { _tag: "Drafted", draft } satisfies DraftOutcome;
  },
  Effect.catchTag("CallRefused", ({ reason }) =>
    Effect.succeed<DraftOutcome>({ _tag: "Refused", reason })
  )
);
