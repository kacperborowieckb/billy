import { Schema } from "effect";

import type { ScriptSources } from "../code-mode/script-sources.ts";

export const TriggerSourcesSchema = Schema.Struct({
  trackerIds: Schema.optionalKey(Schema.Array(Schema.String)),
  notes: Schema.optionalKey(Schema.Boolean),
  fileExtracts: Schema.optionalKey(Schema.Boolean),
});

export type TriggerSources = typeof TriggerSourcesSchema.Type;

export const watchesNothing = ({
  trackerIds = [],
  notes = false,
  fileExtracts = false,
}: TriggerSources) => trackerIds.length === 0 && !notes && !fileExtracts;

export const watchedColumnsOf = ({
  trackerIds = [],
  notes = false,
  fileExtracts = false,
}: TriggerSources) => ({
  watchedTrackerIds: JSON.stringify(trackerIds),
  watchesNotes: notes,
  watchesFileExtracts: fileExtracts,
});

export const scriptSourcesOf = (sources: TriggerSources): ScriptSources => ({
  ...sources,
  drafts: false,
});

const SourcesJsonSchema = Schema.fromJsonString(TriggerSourcesSchema);

export const encodeTriggerSources = Schema.encodeSync(SourcesJsonSchema);

export const decodeTriggerSources = Schema.decodeUnknownSync(SourcesJsonSchema);
