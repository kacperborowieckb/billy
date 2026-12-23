import { DateTime, Duration, Effect, Option, Schema } from "effect";

import type { PendingApprovals } from "../approval/pending-approvals.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool, OwnerApproval } from "../model-gateway/agent-tool.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { changing } from "../receipt/tool-change.ts";
import {
  completeFireActionLook,
  dropFireActionDraft,
  lookedFireActionIntents,
  startFireAction,
} from "../stored-script/fire-action.ts";
import { watchCardOf, watchedSourceNameOf } from "./trigger-card.ts";
import type { CardedWatch } from "./trigger-card.ts";
import { dryRunOf } from "./trigger-dry-run.ts";
import type { DryRunResult } from "./trigger-dry-run.ts";
import {
  endDayText,
  lookedCheckFailedText,
  lookedText,
  lookFailedText,
  triggerSummaryOf,
  watchNotSetUpText,
  watchStartedText,
} from "./trigger-text.ts";
import { lookForWatchToolName, startWatchToolName } from "./trigger-values.ts";
import type { StoredTrigger } from "./triggers.ts";
import type { TriggerToolServices } from "./watch-drafts.ts";

const WatchCardInput = Schema.Struct({
  triggerId: Schema.String,
  connection: Schema.String,
  version: Schema.Number,
  replaces: Schema.Number,
});

type WatchCardCall = typeof WatchCardInput.Type;

export const WatchCardOutputSchema = Schema.Struct({ line: Schema.String });

type WatchCardOutput = typeof WatchCardOutputSchema.Type;

export interface WatchCardToolServices extends TriggerToolServices {
  readonly database: AgentStorage["Service"]["database"];
  readonly draftCard: PendingApprovals["Service"]["draft"];
}

const signInFailures: ReadonlySet<string> = new Set([
  "needs_sign_in",
  "insufficient_scope",
]);

interface CardedVersion {
  readonly current: StoredTrigger;
  readonly next: StoredTrigger;
  readonly isChange: boolean;
}

const cardedVersionOf = Effect.fnUntraced(function* cardedVersionOf(
  { triggers }: WatchCardToolServices,
  { triggerId, version, replaces }: WatchCardCall
) {
  const current = yield* triggers.byId(triggerId);
  const next = yield* triggers.byVersion(triggerId, version);
  if (
    Option.isNone(current) ||
    Option.isNone(next) ||
    current.value.state === "stopped"
  ) {
    return Option.none<CardedVersion>();
  }
  const isChange = current.value.state !== "proposed";
  return isChange && current.value.version !== replaces
    ? Option.none<CardedVersion>()
    : Option.some<CardedVersion>({
        current: current.value,
        next: next.value,
        isChange,
      });
});

interface FailedLook {
  readonly version: CardedVersion;
  readonly connection: string;
  readonly result:
    | Exclude<DryRunResult, { readonly _tag: "Matched" }>
    | { readonly _tag: "ActFailed" };
  readonly answerEventId: string;
}

const failedLook = Effect.fnUntraced(function* failedLook(
  services: WatchCardToolServices,
  { version, connection, result, answerEventId }: FailedLook
) {
  const { next, current, isChange } = version;
  yield* isChange
    ? services.triggers.dropVersion(next.triggerId, next.version)
    : services.triggers.discard(next.triggerId);
  yield* dropFireActionDraft(services, next.fireAction, { isChange });
  const name =
    next.read === undefined
      ? connection
      : watchedSourceNameOf(services.mcp.catalog, next.read);
  if (result._tag !== "Unread") {
    return { line: lookedCheckFailedText(current.label, name, isChange) };
  }
  if (signInFailures.has(result.failureKind)) {
    yield* services.mcp
      .requestConnect(answerEventId, connection)
      .pipe(Effect.orDie);
  }
  return { line: lookFailedText(current.label, name, isChange) };
});

const draftStartCard = Effect.fnUntraced(function* draftStartCard(
  services: WatchCardToolServices,
  { current, next, isChange }: CardedVersion,
  { questionTurn }: OwnerApproval
) {
  const { redactor } = services;
  const watch: CardedWatch = isChange
    ? { kind: "change", current, next }
    : { kind: "set_up", next };
  const card = yield* watchCardOf(services, watch);
  yield* services.draftCard({
    turnEventId: questionTurn.turnEventId,
    toolCallId: `look:${next.triggerId}:${next.version}`,
    toolName: startWatchToolName,
    frozenInput: card.runs?.input,
    summary: redactor.redact(triggerSummaryOf(next)),
    ownerSummary: redactor.redact(card.line),
    ownerDetails: redactor.redact(card.details),
    answerLabels: card.answerLabels,
    callClass: "AlwaysAsk",
    trustLevel: questionTurn.trustLevel,
    expiresAt: DateTime.addDuration(
      yield* DateTime.now,
      Duration.millis(services.behavior.pendingApprovalExpiryMillis)
    ),
  });
});

const look = Effect.fnUntraced(function* look(
  services: WatchCardToolServices,
  call: WatchCardCall,
  ownerApproval: OwnerApproval
) {
  const carded = yield* cardedVersionOf(services, call);
  if (Option.isNone(carded) || !carded.value.next.awaitsLook) {
    return { line: watchNotSetUpText };
  }
  const version = carded.value;
  const { next, isChange } = version;
  const answerEventId = ownerApproval.questionTurn.turnEventId;
  const result = yield* dryRunOf(services, {
    eventId: answerEventId,
    script: next.script,
    sources: next.sources,
    read: next.read,
  });
  if (result._tag !== "Matched") {
    return yield* failedLook(services, {
      version,
      connection: call.connection,
      result,
      answerEventId,
    });
  }
  const actDryRun = yield* lookedFireActionIntents(services, next.fireAction, {
    eventId: answerEventId,
    checked: {
      matches: result.matches,
      trustLevel: result.frozen.trustLevel,
      readUntrustedFileText: result.frozen.readUntrustedFileText,
    },
  });
  if (actDryRun?._tag === "Failed") {
    return yield* failedLook(services, {
      version,
      connection: call.connection,
      result: { _tag: "ActFailed" },
      answerEventId,
    });
  }
  yield* services.database.transaction(() =>
    Effect.gen(function* cardEffect() {
      yield* services.triggers.completeLook(next, result.matches, {
        isFirstVersion: !isChange,
      });
      yield* completeFireActionLook(services, next.fireAction, actDryRun);
      const looked = yield* cardedVersionOf(services, call);
      if (Option.isSome(looked)) {
        yield* draftStartCard(services, looked.value, ownerApproval);
      }
    })
  );
  return { line: lookedText(isChange) };
});

const start = Effect.fnUntraced(function* start(
  services: WatchCardToolServices,
  call: WatchCardCall,
  { questionTurn }: OwnerApproval
) {
  const { triggers, condition } = services;
  const carded = yield* cardedVersionOf(services, call);
  if (Option.isNone(carded) || carded.value.next.awaitsLook) {
    return { line: watchNotSetUpText };
  }
  const { next, isChange } = carded.value;
  if (!isChange) {
    yield* triggers.activate(next, questionTurn.trustLevel);
  } else if (
    !(yield* triggers.applyVersion(
      next.triggerId,
      next.version,
      questionTurn.trustLevel
    ))
  ) {
    return { line: watchNotSetUpText };
  }
  yield* startFireAction(services, next.fireAction, questionTurn.trustLevel);
  return {
    line: watchStartedText(
      next.label,
      endDayText(next, yield* condition.timeZone)
    ),
  };
});

interface WatchCardTool {
  readonly name: string;
  readonly summary: string;
  readonly callsAService: boolean;
  readonly work: (
    services: WatchCardToolServices,
    call: WatchCardCall,
    ownerApproval: OwnerApproval
  ) => Effect.Effect<WatchCardOutput, unknown>;
}

const watchCardTool = (
  services: WatchCardToolServices,
  eventId: string,
  { name, summary, callsAService, work }: WatchCardTool
): AgentTool =>
  recordedTool<WatchCardCall, WatchCardOutput, unknown>(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name,
      description: summary,
      inputSchema: WatchCardInput,
      callClass: "AlwaysAsk",
      decidingValues: () => Effect.succeed([]),
      change: () => changing("new watch"),
      resolve: (input) => Effect.succeed(input),
      approvalSummary: () => summary,
      ...(callsAService ? { hasExternalEffect: true as const } : {}),
      failureMessage: watchNotSetUpText,
      work: (call, { ownerApproval }) =>
        ownerApproval === undefined
          ? Effect.fail(new ToolFailed({ message: watchNotSetUpText }))
          : work(services, call, ownerApproval),
    }
  );

export const lookForWatchTool = (
  services: WatchCardToolServices,
  eventId: string
) =>
  watchCardTool(services, eventId, {
    name: lookForWatchToolName,
    summary: "Look at the service to set up a watch",
    callsAService: true,
    work: look,
  });

export const startWatchTool = (
  services: WatchCardToolServices,
  eventId: string
) =>
  watchCardTool(services, eventId, {
    name: startWatchToolName,
    summary: "Start a watch",
    callsAService: false,
    work: start,
  });
