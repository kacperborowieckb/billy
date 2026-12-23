import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { OwnerId } from "../owner-id.ts";
import { holdProactiveMessage } from "../personal-agent/fired-hold.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type {
  ScheduleFiredEvent,
  TriggerFiredEvent,
} from "../personal-agent/inbox.ts";
import type { SideSession } from "../personal-agent/turn-session.ts";
import { quietHoursEnd } from "../proactive/proactive-gate.ts";
import type { RunStoredScript } from "../schedule/schedule-action.ts";
import { Triggers } from "../trigger/triggers.ts";
import type { StoredFire, StoredTrigger } from "../trigger/triggers.ts";
import { endFiredEvent, startAndRun } from "./stored-script-run.ts";
import { StoredScripts } from "./stored-scripts.ts";

const activeScriptOf = Effect.fnUntraced(function* activeScriptOf(
  storedScriptId: string
) {
  const script = yield* (yield* StoredScripts).byId(storedScriptId);
  return Option.filter(script, ({ state }) => state === "active");
});

interface RunContext {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly session: SideSession;
}

export const runStoredScriptOfSchedule = Effect.fnUntraced(
  function* runStoredScriptOfSchedule(
    context: RunContext & { readonly event: ScheduleFiredEvent },
    action: RunStoredScript
  ) {
    const { behavior, event } = context;
    const script = yield* activeScriptOf(action.storedScriptId);
    if (Option.isNone(script)) {
      yield* endFiredEvent(event);
      return "subject_changed" as const;
    }
    const quietUntil = yield* quietHoursEnd(behavior);
    if (Option.isSome(quietUntil)) {
      return yield* holdProactiveMessage({
        event,
        until: quietUntil.value,
        reason: "quiet_hours",
      });
    }
    return yield* startAndRun({
      ...context,
      start: { _tag: "Schedule" },
      script: script.value,
    });
  }
);

export const runStoredScriptOfFire = Effect.fnUntraced(
  function* runStoredScriptOfFire(
    context: RunContext & { readonly event: TriggerFiredEvent },
    {
      trigger,
      fire,
      storedScriptId,
    }: {
      readonly trigger: StoredTrigger;
      readonly fire: StoredFire;
      readonly storedScriptId: string;
    }
  ) {
    const { behavior, event } = context;
    const script = yield* activeScriptOf(storedScriptId);
    if (Option.isNone(script)) {
      yield* (yield* Inbox).markDone([event]);
      return "subject_changed" as const;
    }
    const quietUntil = yield* quietHoursEnd(behavior);
    if (Option.isSome(quietUntil)) {
      yield* (yield* Triggers).holdFire(fire.fireId, quietUntil.value);
      return "quiet_hours" as const;
    }
    return yield* startAndRun({
      ...context,
      start: { _tag: "TriggerFire", trigger, fire },
      script: { ...script.value, label: trigger.label },
    });
  }
);
