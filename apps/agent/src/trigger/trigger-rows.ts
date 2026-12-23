import type { TrustLevel } from "../notes/note.ts";
import { decodeMatches, decodeMatchValues } from "./trigger-matches.ts";
import type { MatchValues, TriggerMatch } from "./trigger-matches.ts";
import { decodeTriggerRead } from "./trigger-read.ts";
import type { TriggerRead } from "./trigger-read.ts";
import type {
  triggerFires,
  triggers,
  triggerVersions,
} from "./trigger-schema.ts";
import { decodeTriggerSources } from "./trigger-sources.ts";
import type { TriggerSources } from "./trigger-sources.ts";
import type { TriggerPauseReason, TriggerState } from "./trigger-values.ts";

export interface FireAction {
  readonly storedScriptId: string;
  readonly storedScriptVersion: number;
}

export interface StoredTrigger {
  readonly triggerId: string;
  readonly state: TriggerState;
  readonly version: number;
  readonly trustLevel: TrustLevel;
  readonly label: string;
  readonly whenLine: string;
  readonly goal: string;
  readonly script: string;
  readonly sources: TriggerSources;
  readonly read: TriggerRead | undefined;
  readonly awaitsLook: boolean;
  readonly dryRunMatches: readonly TriggerMatch[];
  readonly endsAt: string;
  readonly fireAction: FireAction | undefined;
  readonly sourceEventId: string;
  readonly createdAt: string;
  readonly watchedSince: string;
  readonly wakeSequence: number;
  readonly forgetCount: number;
  readonly usageDay: string | null;
  readonly lastCheckedAt: string | null;
  readonly pausedFor: TriggerPauseReason | null;
  readonly toldUnchecked: boolean;
}

export interface StoredFire {
  readonly fireId: string;
  readonly triggerId: string;
  readonly version: number;
  readonly fireKey: string;
  readonly matchValues: MatchValues;
  readonly trustLevel: TrustLevel;
  readonly readUntrustedFileText: boolean;
  readonly recordIds: readonly string[];
  readonly firedAt: string;
}

export interface CheckedMatches {
  readonly triggerId: string;
  readonly version: number;
  readonly wakeSequence: number;
  readonly forgetCount: number;
  readonly matches: readonly TriggerMatch[];
  readonly trustLevel: TrustLevel;
  readonly readUntrustedFileText: boolean;
  readonly recordIds: readonly string[];
}

export interface CommittedCheck {
  readonly checkCount: number;
  readonly fired: readonly TriggerMatch[];
}

export const storedTriggerOf = ({
  triggers: trigger,
  trigger_versions: version,
}: {
  readonly triggers: typeof triggers.$inferSelect;
  readonly trigger_versions: typeof triggerVersions.$inferSelect;
}): StoredTrigger => ({
  triggerId: trigger.triggerId,
  state: trigger.state,
  version: version.version,
  trustLevel: trigger.trustLevel,
  label: version.label,
  whenLine: version.whenLine,
  goal: version.goal,
  script: version.script,
  sources: decodeTriggerSources(version.sources),
  read: version.read === null ? undefined : decodeTriggerRead(version.read),
  awaitsLook: version.awaitsLook,
  dryRunMatches: decodeMatches(version.dryRunMatches),
  endsAt: version.endsAt,
  fireAction:
    version.storedScriptId === null || version.storedScriptVersion === null
      ? undefined
      : {
          storedScriptId: version.storedScriptId,
          storedScriptVersion: version.storedScriptVersion,
        },
  sourceEventId: trigger.sourceEventId,
  createdAt: trigger.createdAt,
  watchedSince: trigger.watchedSince ?? trigger.createdAt,
  wakeSequence: trigger.wakeSequence,
  forgetCount: trigger.forgetCount,
  usageDay: trigger.usageDay,
  lastCheckedAt: trigger.lastCheckedAt,
  pausedFor: trigger.state === "paused" ? trigger.pausedFor : null,
  toldUnchecked: trigger.toldUnchecked,
});

export const storedFireOf = (
  row: typeof triggerFires.$inferSelect
): StoredFire => ({
  fireId: row.fireId,
  triggerId: row.triggerId,
  version: row.version,
  fireKey: row.fireKey,
  matchValues: decodeMatchValues(row.matchValues),
  trustLevel: row.trustLevel,
  readUntrustedFileText: row.readUntrustedFileText,
  recordIds: JSON.parse(row.recordIds) as string[],
  firedAt: row.firedAt,
});
