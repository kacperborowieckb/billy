import { Schema } from "effect";

export const noDataKinds = ["no_tracker", "before_first_entry"] as const;

export const NoDataSchema = Schema.Struct({
  kind: Schema.Literals(noDataKinds),
  trackerIds: Schema.Array(Schema.String),
});

export type NoData = typeof NoDataSchema.Type;

export type NoDataKind = NoData["kind"];
