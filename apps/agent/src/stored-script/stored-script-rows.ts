import { Schema } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import { RecurrenceRuleJsonSchema } from "../time/recurrence-rule.ts";
import type { RecurrenceRule } from "../time/recurrence-rule.ts";
import {
  decodeTriggerRead,
  encodeTriggerRead,
} from "../trigger/trigger-read.ts";
import type { TriggerRead } from "../trigger/trigger-read.ts";
import {
  decodeTriggerSources,
  encodeTriggerSources,
} from "../trigger/trigger-sources.ts";
import type { TriggerSources } from "../trigger/trigger-sources.ts";
import {
  decodeScriptManifest,
  encodeScriptManifest,
} from "./script-manifest.ts";
import type { ScriptManifest } from "./script-manifest.ts";
import type {
  storedScripts,
  storedScriptVersions,
} from "./stored-script-schema.ts";
import type { StoredScriptState } from "./stored-script-values.ts";

const encodeRhythm = Schema.encodeSync(RecurrenceRuleJsonSchema);

const decodeRhythm = Schema.decodeUnknownSync(RecurrenceRuleJsonSchema);

const startOf = (
  rhythm: string | null,
  triggerId: string | null
): StoredScriptStart =>
  triggerId === null
    ? { _tag: "Schedule", rhythm: decodeRhythm(rhythm) }
    : { _tag: "TriggerFire", triggerId };

const RecordIdsJsonSchema = Schema.fromJsonString(Schema.Array(Schema.String));

export const encodeRecordIds = Schema.encodeSync(RecordIdsJsonSchema);

export type StoredScriptStart =
  | { readonly _tag: "Schedule"; readonly rhythm: RecurrenceRule }
  | { readonly _tag: "TriggerFire"; readonly triggerId: string };

export type ScheduleStart = Extract<StoredScriptStart, { _tag: "Schedule" }>;

export interface StoredScriptVersion {
  readonly label: string;
  readonly goal: string;
  readonly script: string;
  readonly sources: TriggerSources;
  readonly read: TriggerRead | undefined;
  readonly manifest: ScriptManifest;
  readonly start: StoredScriptStart;
  readonly dryRunIntents: number;
  readonly awaitsLook: boolean;
}

export interface StoredScript extends StoredScriptVersion {
  readonly storedScriptId: string;
  readonly state: StoredScriptState;
  readonly version: number;
  readonly trustLevel: TrustLevel;
  readonly sourceEventId: string;
  readonly createdAt: string;
  readonly scheduleId: string | null;
  readonly forgetCount: number;
}

export interface ProposedStoredScript extends StoredScriptVersion {
  readonly storedScriptId: string;
  readonly sourceEventId: string;
  readonly trustLevel: TrustLevel;
}

export interface ScheduledStoredScript extends StoredScript {
  readonly start: ScheduleStart;
}

export const isScheduled = (
  script: StoredScript
): script is ScheduledStoredScript => script.start._tag === "Schedule";

export interface ProposedStoredScriptVersion extends StoredScriptVersion {
  readonly storedScriptId: string;
  readonly proposalId: string;
}

export interface StartedRun {
  readonly runEventId: string;
  readonly storedScriptId: string;
  readonly version: number;
  readonly trustLevel: TrustLevel;
  readonly recordIds: readonly string[];
}

export type ScriptRow = typeof storedScripts.$inferSelect;

export type VersionRow = typeof storedScriptVersions.$inferSelect;

export const storedScriptOf = ({
  scriptRow,
  versionRow,
}: {
  readonly scriptRow: ScriptRow;
  readonly versionRow: VersionRow;
}): StoredScript => ({
  storedScriptId: scriptRow.storedScriptId,
  state: scriptRow.state,
  version: versionRow.version,
  trustLevel: scriptRow.trustLevel,
  sourceEventId: scriptRow.sourceEventId,
  createdAt: scriptRow.createdAt,
  scheduleId: scriptRow.scheduleId,
  forgetCount: scriptRow.forgetCount,
  label: versionRow.label,
  goal: versionRow.goal,
  script: versionRow.script,
  sources: decodeTriggerSources(versionRow.sources),
  read:
    versionRow.read === null ? undefined : decodeTriggerRead(versionRow.read),
  manifest: decodeScriptManifest(versionRow.manifest),
  start: startOf(versionRow.rhythm, scriptRow.triggerId),
  dryRunIntents: versionRow.dryRunIntents,
  awaitsLook: versionRow.awaitsLook,
});

export const versionColumnsOf = (version: StoredScriptVersion) => ({
  label: version.label,
  goal: version.goal,
  script: version.script,
  sources: encodeTriggerSources(version.sources),
  read: version.read === undefined ? null : encodeTriggerRead(version.read),
  manifest: encodeScriptManifest(version.manifest),
  rhythm:
    version.start._tag === "Schedule"
      ? encodeRhythm(version.start.rhythm)
      : null,
  dryRunIntents: version.dryRunIntents,
  awaitsLook: version.awaitsLook,
});
