import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { OwnerId } from "../owner-id.ts";
import type {
  ScheduleFiredEvent,
  TriggerFiredEvent,
} from "../personal-agent/inbox.ts";
import type { SideSession } from "../personal-agent/turn-session.ts";
import { sourceConnectionOfRead } from "../trigger/trigger-card.ts";
import { serviceReadOf } from "../trigger/trigger-read.ts";
import type { StoredFire, StoredTrigger } from "../trigger/triggers.ts";
import type { StoredScript } from "./stored-scripts.ts";

type RunStart =
  | { readonly _tag: "Schedule" }
  | {
      readonly _tag: "TriggerFire";
      readonly trigger: StoredTrigger;
      readonly fire: StoredFire;
    };

export interface StoredScriptRun {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent | TriggerFiredEvent;
  readonly start: RunStart;
  readonly session: SideSession;
  readonly script: StoredScript;
}

export const turnKindOf = ({ start }: StoredScriptRun) =>
  start._tag === "Schedule" ? "scheduled_task" : "trigger";

export const firedRecordIdsOf = ({ start }: StoredScriptRun) =>
  start._tag === "TriggerFire" ? start.fire.recordIds : [];

export const sourceConnectionsOf = ({ start, script }: StoredScriptRun) => {
  if (start._tag === "TriggerFire") {
    return start.trigger.read === undefined
      ? []
      : [sourceConnectionOfRead(start.trigger.read)];
  }
  const read = serviceReadOf(script.read);
  return read === undefined ? [] : [read.connection];
};
