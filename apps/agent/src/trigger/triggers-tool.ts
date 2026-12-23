import type { JSONValue } from "ai";
import { Effect, Option } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import type { CallClass } from "../approval/call-class.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { changing } from "../receipt/tool-change.ts";
import { startFireAction } from "../stored-script/fire-action.ts";
import { ensurePageWatchRoom } from "./page-watch-limit.ts";
import { watchCardOf, watchedServiceOf } from "./trigger-card.ts";
import { isPageWatchRead, serviceReadOf } from "./trigger-read.ts";
import { endDayText, triggerSummaryOf } from "./trigger-text.ts";
import { triggerToolName } from "./trigger-values.ts";
import type { StoredTrigger } from "./triggers.ts";
import { watchDestinationsOf } from "./watch-destinations.ts";
import { wordsOrFail, planChange, planSetUp } from "./watch-drafts.ts";
import type {
  TriggerToolServices,
  WatchDraft,
  WatchTurn,
} from "./watch-drafts.ts";
import { labelForModel, listWatches, liveStateOf } from "./watch-listing.ts";
import {
  controlNeedsOwnerWordsMessage,
  stoppedWatchMessage,
  triggerNotSetUpMessage,
  unknownWatchMessage,
} from "./watch-messages.ts";
import { everyOperation, offerOnly } from "./watch-tool-shapes.ts";
import type { TriggersCall, WatchToolShape } from "./watch-tool-shapes.ts";

export const notConnectedWatchMessage = (service: string) =>
  `${service} is not connected, so the watch stays paused. Code adds a button to connect it after your reply. Tell the Owner to tap it and then to ask again.`;

export const alreadyRunningWatchMessage =
  "This watch already runs. Tell the Owner that it goes on. Nothing changed.";

type Target =
  | { readonly op: "list"; readonly includeStopped: boolean }
  | { readonly op: "set_up"; readonly draft: WatchDraft }
  | {
      readonly op: "change";
      readonly trigger: StoredTrigger;
      readonly draft: WatchDraft;
    }
  | {
      readonly op: "resume";
      readonly trigger: StoredTrigger;
      readonly signInId: string | undefined;
    }
  | {
      readonly op: "pause" | "stop";
      readonly trigger: StoredTrigger;
    };

const cardedOperations: ReadonlySet<string> = new Set([
  "set_up",
  "resume",
  "change",
]);

const callClassOfOperation = ({ op }: TriggersCall): CallClass =>
  cardedOperations.has(op) ? "AlwaysAsk" : "Read";

const watchOf = Effect.fnUntraced(function* watchOf(
  { triggers }: TriggerToolServices,
  watchId: string | undefined
) {
  const trigger =
    watchId === undefined
      ? Option.none<StoredTrigger>()
      : yield* triggers.byId(watchId);
  return Option.isNone(trigger) || trigger.value.state === "proposed"
    ? yield* new ToolFailed({ message: unknownWatchMessage })
    : trigger.value;
});

const resumeTargetOf = Effect.fnUntraced(function* resumeTargetOf(
  services: TriggerToolServices,
  { eventId }: WatchTurn,
  trigger: StoredTrigger
) {
  const { mcp } = services;
  if ((yield* liveStateOf(trigger)) === "active") {
    return yield* new ToolFailed({ message: alreadyRunningWatchMessage });
  }
  if (trigger.read !== undefined && isPageWatchRead(trigger.read)) {
    yield* ensurePageWatchRoom(services.triggers, trigger.triggerId);
  }
  const connection = serviceReadOf(trigger.read)?.connection;
  if (connection !== undefined && mcp.states.get(connection) !== "ready") {
    yield* mcp.requestConnect(eventId, connection).pipe(Effect.orDie);
    return yield* new ToolFailed({
      message: notConnectedWatchMessage(
        watchedServiceOf(mcp.catalog, connection).name
      ),
    });
  }
  return {
    op: "resume",
    trigger,
    signInId:
      connection === undefined ? undefined : mcp.signIns.get(connection),
  } satisfies Target;
});

const targetOfCall = Effect.fnUntraced(function* targetOfCall(
  services: TriggerToolServices,
  turn: WatchTurn,
  call: TriggersCall
) {
  if (call.op === "list") {
    return {
      op: "list",
      includeStopped: call.includeStopped ?? false,
    } satisfies Target;
  }
  if (call.op === "set_up") {
    return {
      op: "set_up",
      draft: yield* planSetUp(services, turn, call),
    } satisfies Target;
  }
  yield* wordsOrFail(turn.ownerWords, controlNeedsOwnerWordsMessage);
  const trigger = yield* watchOf(services, call.watchId);
  if (call.op !== "stop" && trigger.state === "stopped") {
    return yield* new ToolFailed({ message: stoppedWatchMessage });
  }
  if (call.op === "change") {
    return {
      op: "change",
      trigger,
      draft: yield* planChange(services, turn, {
        current: trigger,
        request: call,
      }),
    } satisfies Target;
  }
  if (call.op === "resume") {
    return yield* resumeTargetOf(services, turn, trigger);
  }
  return { op: call.op, trigger } satisfies Target;
});

const targetOf =
  (services: TriggerToolServices, turn: WatchTurn) =>
  (call: TriggersCall): Effect.Effect<Target, ToolFailed> =>
    targetOfCall(services, turn, call).pipe(
      Effect.mapError((failure) =>
        failure instanceof ToolFailed
          ? failure
          : new ToolFailed({ message: triggerNotSetUpMessage })
      )
    );

const cardOfTarget = Effect.fnUntraced(function* cardOfTarget(
  services: TriggerToolServices,
  target: Target,
  access: OwnerSummaryAccess
) {
  switch (target.op) {
    case "set_up": {
      return Option.some(
        yield* watchCardOf(services, {
          kind: "set_up",
          next: yield* target.draft.drafted(access),
        })
      );
    }
    case "change": {
      return Option.some(
        yield* watchCardOf(services, {
          kind: "change",
          current: target.trigger,
          next: yield* target.draft.drafted(access),
        })
      );
    }
    case "resume": {
      return Option.some(
        yield* watchCardOf(services, {
          kind: "resume",
          current: target.trigger,
          hasEnded: (yield* liveStateOf(target.trigger)) === "ended",
        })
      );
    }
    default: {
      return Option.none();
    }
  }
});

const watchingNow = Effect.fnUntraced(function* watchingNow(
  { triggers, condition }: TriggerToolServices,
  { triggerId }: StoredTrigger
) {
  const trigger = yield* triggers.byId(triggerId);
  if (Option.isNone(trigger)) {
    return yield* new ToolFailed({ message: triggerNotSetUpMessage });
  }
  return {
    watching: labelForModel(trigger.value),
    until: endDayText(trigger.value, yield* condition.timeZone),
    next: "Say in one short line that you watch it now and until when.",
  };
});

const approvedTrustLevelOf = ({ ownerApproval }: WorkCall) =>
  ownerApproval === undefined
    ? Effect.fail(new ToolFailed({ message: triggerNotSetUpMessage }))
    : Effect.succeed(ownerApproval.questionTurn.trustLevel);

const changedSinceCardMessage =
  "The watch could not change: it was stopped, changed, or its end date passed after the card. Nothing changed.";

const recordWatchOf = (draft: WatchDraft) =>
  draft.drafted(undefined).pipe(
    Effect.filterOrFail(
      (trigger) => trigger.read === undefined,
      () => new ToolFailed({ message: triggerNotSetUpMessage })
    )
  );

const runTarget = Effect.fnUntraced(function* runTarget(
  services: TriggerToolServices,
  target: Target,
  call: WorkCall
) {
  const { triggers } = services;
  switch (target.op) {
    case "list": {
      return yield* listWatches(services, target.includeStopped);
    }
    case "set_up": {
      const next = yield* recordWatchOf(target.draft);
      const trustLevel = yield* approvedTrustLevelOf(call);
      yield* triggers.activate(next, trustLevel);
      yield* startFireAction(services, next.fireAction, trustLevel);
      return yield* watchingNow(services, next);
    }
    case "change": {
      const next = yield* recordWatchOf(target.draft);
      const trustLevel = yield* approvedTrustLevelOf(call);
      const applied = yield* triggers.applyVersion(
        target.trigger.triggerId,
        next.version,
        trustLevel
      );
      if (!applied) {
        return yield* new ToolFailed({ message: changedSinceCardMessage });
      }
      yield* startFireAction(services, next.fireAction, trustLevel);
      return yield* watchingNow(services, next);
    }
    case "resume": {
      yield* approvedTrustLevelOf(call);
      return (yield* triggers.resume(target.trigger.triggerId, target.signInId))
        ? yield* watchingNow(services, target.trigger)
        : yield* new ToolFailed({ message: changedSinceCardMessage });
    }
    case "pause": {
      return (yield* triggers.pause(target.trigger.triggerId))
        ? { paused: labelForModel(target.trigger) }
        : { changed: false, state: yield* liveStateOf(target.trigger) };
    }
    case "stop": {
      return (yield* triggers.stop(target.trigger.triggerId))
        ? { stopped: labelForModel(target.trigger) }
        : { changed: false, state: target.trigger.state };
    }
    default: {
      return target satisfies never;
    }
  }
});

const summaryOfTarget = (target: Target) => {
  switch (target.op) {
    case "list": {
      return "List the watches";
    }
    case "set_up": {
      return triggerSummaryOf(target.draft);
    }
    case "change": {
      return `Change the watch to: ${triggerSummaryOf(target.draft)}`;
    }
    case "resume": {
      return `Resume: ${triggerSummaryOf(target.trigger)}`;
    }
    case "pause":
    case "stop": {
      return `${target.op === "pause" ? "Pause" : "Stop"}: ${triggerSummaryOf(target.trigger)}`;
    }
    default: {
      return target satisfies never;
    }
  }
};

const targetStateOf = (target: Target) =>
  target.op === "change" || target.op === "resume"
    ? {
        version: target.trigger.version,
        stopped: target.trigger.state === "stopped",
        ...(target.op === "resume" && target.signInId !== undefined
          ? { signInId: target.signInId }
          : {}),
      }
    : undefined;

const watchToolOf = (
  services: TriggerToolServices,
  turn: WatchTurn,
  { description, callClass, inputSchema }: WatchToolShape
): AgentTool => {
  const { eventId } = turn;
  const resolve = targetOf(services, turn);
  return recordedTool<TriggersCall, JSONValue, unknown, Target>(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: triggerToolName,
      ability: {
        group: "Watches",
        hint: 'Tell the Owner when something happens in their own records, on a web page, or in a connected service, also when they word it as "let me know", and list, change, or stop a watch.',
      },
      description,
      inputSchema,
      callClass,
      callClassOfInput: callClassOfOperation,
      outsideDestinationsOf: (input) =>
        watchDestinationsOf(services.mcp, input),
      decidingValues: () => Effect.succeed([]),
      change: ({ op }) => {
        if (op === "list") {
          return;
        }
        return changing(op === "set_up" ? "new watch" : "change to a watch");
      },
      resolve,
      approvalSummary: summaryOfTarget,
      targetState: targetStateOf,
      codeCardOf: (input, access) =>
        resolve(input).pipe(
          Effect.flatMap((target) => cardOfTarget(services, target, access)),
          Effect.mapError((failure) =>
            failure instanceof ToolFailed
              ? failure
              : new ToolFailed({ message: triggerNotSetUpMessage })
          )
        ),
      failureMessage: triggerNotSetUpMessage,
      work: (target: Target, call) => runTarget(services, target, call),
    }
  );
};

export const triggersTool = (
  services: TriggerToolServices,
  turn: WatchTurn
): AgentTool => watchToolOf(services, turn, everyOperation);

export const offerWatchTool = (
  services: TriggerToolServices,
  turn: WatchTurn
): AgentTool => watchToolOf(services, turn, offerOnly);
