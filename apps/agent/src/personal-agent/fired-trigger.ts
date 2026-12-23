import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { recordScriptRunReads } from "../code-mode/script-run-reads.ts";
import { Files } from "../file/files.ts";
import { holdFiredTrigger } from "../own-work/hold-fired-run.ts";
import type { OwnerId } from "../owner-id.ts";
import { quietHoursEnd } from "../proactive/proactive-gate.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import { runStoredScriptOfFire } from "../stored-script/stored-script-start.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { sourceConnectionOfRead } from "../trigger/trigger-card.ts";
import { triggerAlertText } from "../trigger/trigger-text.ts";
import { Triggers } from "../trigger/triggers.ts";
import type { StoredFire, StoredTrigger } from "../trigger/triggers.ts";
import { recordWake } from "../wake-reason/record-wake.ts";
import type { WorkLogSubject } from "../work-log/work-log-values.ts";
import { inPrimaryChannel } from "./channel-of-event.ts";
import {
  fail,
  recordFailure,
  send,
  sendFailureNotice,
  staySilent,
} from "./delivery.ts";
import {
  endsWithStartedJob,
  goesToWaitingJob,
  handOverOf,
  jobRequestOfTrigger,
} from "./fired-job-start.ts";
import { Inbox } from "./inbox.ts";
import type { TriggerFiredEvent } from "./inbox.ts";
import { runModelTurn } from "./model-turn.ts";
import {
  reachedCostLimit,
  recordCostLimitReached,
} from "./owner-cost-limit-gate.ts";
import { sideSessionToolsOf } from "./side-session-tools.ts";
import { replied } from "./stored-turn.ts";
import { triggerInstructions, triggerSection } from "./trigger-section.ts";
import { sendFailureOf } from "./turn-failure.ts";
import { TurnProgress } from "./turn-progress.ts";
import { triggerTraceOf } from "./turn-record.ts";
import { settleFromJournal } from "./turn-recovery.ts";
import { sideSession } from "./turn-session.ts";
import type { SideSession } from "./turn-session.ts";
import {
  wakeReasonOfSettledRun,
  wakeReasonOfTurn,
} from "./wake-reason-of-run.ts";

const goalInputOf = ({ goal }: Pick<StoredTrigger, "goal">) => ({
  role: "user" as const,
  content: goal,
});

const markerOf = Effect.fnUntraced(function* markerOf(
  behavior: BehaviorConfig,
  firedAt: string
) {
  const instant = DateTime.makeUnsafe(firedAt);
  const timeZone = yield* ownerTimeZone(behavior);
  return {
    kind: "Trigger" as const,
    localTime: Option.isSome(timeZone)
      ? localTimeOf(instant, timeZone.value)
      : `${DateTime.formatIso(instant)} UTC`,
  };
});

const triggerSubjectOf = ({
  triggerId,
}: Pick<StoredTrigger, "triggerId">): WorkLogSubject => ({
  kind: "trigger",
  id: triggerId,
});

interface TriggerRun {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: TriggerFiredEvent;
  readonly trigger: StoredTrigger;
  readonly fire: StoredFire;
  readonly session: SideSession;
}

const sendAlertWithoutModel = Effect.fnUntraced(
  function* sendAlertWithoutModel({
    event,
    trigger,
    fire,
    session,
  }: TriggerRun) {
    const inbox = yield* Inbox;
    const text = triggerAlertText(trigger);
    const delivery = yield* send(event, text);
    if (delivery._tag === "Failed") {
      yield* fail(event, "trigger", sendFailureOf(delivery));
      return "failed" as const;
    }
    yield* session.commit({
      eventId: event.eventId,
      inputs: [goalInputOf(trigger)],
      steps: [],
      ending: replied(text),
      trustLevel: fire.trustLevel,
      ownTrustLevel: fire.trustLevel,
    });
    yield* inbox.markDone([event]);
    return "cost_limit" as const;
  }
);

const runTriggerTurn = Effect.fnUntraced(function* runTriggerTurn(
  run: TriggerRun
) {
  const { ownerId, behavior, event, trigger, fire, session } = run;
  const inbox = yield* Inbox;
  yield* recordScriptRunReads(fire.recordIds, event.eventId);
  yield* (yield* Files).recordTextReadsOfRecords(fire.recordIds, event.eventId);
  const request = jobRequestOfTrigger(trigger, fire, event.eventId);
  const result = yield* runModelTurn({
    ownerId,
    behavior,
    session,
    kind: {
      task: "trigger",
      event,
      inputs: [goalInputOf(trigger)],
      instructions: [triggerInstructions],
      tools: yield* session.toolsFor(event.eventId),
      trustLevel: fire.trustLevel,
      approvals: {
        _tag: "Propose",
        origin: { _tag: "SideSessionRun", runEventId: event.eventId },
      },
      runWithoutOwnerWords: true,
      workLogRun: {
        subject: triggerSubjectOf(trigger),
        runId: event.eventId,
      },
      handOver: yield* handOverOf(request, behavior),
      prepare: Effect.succeed({
        situation: [triggerSection(trigger, fire)],
        situationSources:
          trigger.read === undefined
            ? []
            : [sourceConnectionOfRead(trigger.read)],
        gotUntrustedFileText: fire.readUntrustedFileText,
        mayHoldPrivateText: request.trust.mayHoldPrivateText,
        lateText: (text: string) => text,
      }),
      traceOf: (model) =>
        triggerTraceOf({
          event,
          triggerId: fire.triggerId,
          version: fire.version,
          ...model,
        }),
    },
  });
  switch (result._tag) {
    case "Sent":
    case "Silent": {
      yield* inbox.markDone([event]);
      break;
    }
    case "Failed": {
      yield* recordFailure(event, "trigger", result.failure);
      yield* sendFailureNotice({
        event,
        session,
        text: triggerAlertText(trigger),
      });
      break;
    }
    case "SendFailed": {
      yield* fail(event, "trigger", result.failure);
      break;
    }
    case "Superseded":
    case "Held": {
      break;
    }
    default: {
      return result satisfies never;
    }
  }
  return wakeReasonOfTurn(result);
});

interface FiredTrigger {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: TriggerFiredEvent;
  readonly trigger: StoredTrigger;
  readonly fire: StoredFire;
}

const runFiredTrigger = Effect.fnUntraced(function* runFiredTrigger({
  ownerId,
  behavior,
  event,
  trigger,
  fire,
}: FiredTrigger) {
  const inbox = yield* Inbox;
  const triggers = yield* Triggers;
  const progress = yield* TurnProgress;
  if (trigger.state === "stopped") {
    yield* inbox.markDone([event]);
    return "subject_changed" as const;
  }
  if ((yield* holdFiredTrigger(event)) !== "Runs") {
    return "paused" as const;
  }
  const session = sideSession({
    toolsFor: sideSessionToolsOf(
      behavior,
      runFacts.trigger,
      triggerSubjectOf(trigger)
    ),
    marker: yield* progress.keepWriteBackMarker(
      event.eventId,
      yield* markerOf(behavior, fire.firedAt)
    ),
    promptTrustLevel: fire.trustLevel,
  });
  const { fireAction } = trigger;
  if (fireAction !== undefined) {
    return yield* runStoredScriptOfFire(
      { ownerId, behavior, event, session },
      {
        trigger,
        fire,
        storedScriptId: fireAction.storedScriptId,
      }
    );
  }
  const run = {
    ownerId,
    behavior,
    event,
    trigger,
    fire,
    session,
  };
  const outcome = yield* settleFromJournal(event, {
    turnKind: "trigger",
    resumeUnsent: () => Effect.succeed("unanswered" as const),
    failureNoticeText: () =>
      Effect.succeed<string | undefined>(triggerAlertText(trigger)),
    session,
    trustLevel: fire.trustLevel,
    inputs: [goalInputOf(trigger)],
  });
  if (outcome === "settled") {
    return yield* wakeReasonOfSettledRun(event.eventId);
  }
  if (yield* goesToWaitingJob(trigger, fire)) {
    yield* staySilent(event);
    yield* inbox.markDone([event]);
    return "already_running" as const;
  }
  if (yield* endsWithStartedJob(event)) {
    yield* inbox.markDone([event]);
    return "job_started" as const;
  }
  if ((yield* progress.usedStepCount(event.eventId)) === 0) {
    const quietUntil = yield* quietHoursEnd(behavior);
    if (Option.isSome(quietUntil)) {
      yield* triggers.holdFire(event.fireId, quietUntil.value);
      return "quiet_hours" as const;
    }
    const reached = yield* reachedCostLimit(behavior);
    if (reached !== undefined) {
      yield* recordCostLimitReached({
        ownerId,
        eventId: event.eventId,
        status: reached,
        turnKind: "trigger",
      });
      return yield* sendAlertWithoutModel(run);
    }
  }
  return yield* runTriggerTurn(run);
});

export const handleFiredTrigger = Effect.fnUntraced(
  function* handleFiredTrigger(
    ownerId: OwnerId,
    behavior: BehaviorConfig,
    event: TriggerFiredEvent
  ) {
    const triggers = yield* Triggers;
    const fire = yield* triggers.fireById(event.fireId);
    const trigger = Option.isNone(fire)
      ? Option.none<StoredTrigger>()
      : yield* triggers.byVersion(fire.value.triggerId, fire.value.version);
    if (Option.isNone(fire) || Option.isNone(trigger)) {
      yield* (yield* Inbox).markDone([event]);
      return;
    }
    yield* runFiredTrigger({
      ownerId,
      behavior,
      event,
      trigger: trigger.value,
      fire: fire.value,
    }).pipe(
      recordWake({
        eventId: event.eventId,
        subjects: Effect.succeed([
          { kind: "trigger", id: fire.value.triggerId },
        ]),
      })
    );
  },
  inPrimaryChannel
);
