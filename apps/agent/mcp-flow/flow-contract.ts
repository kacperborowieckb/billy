import { Schema } from "effect";

export const flowObservationRoute = "/mcp-flow/observation";

export const flowToolChangeRoute = "/mcp-flow/changed-tool";

export const FlowToolChangeRequestSchema = Schema.Struct({
  ownerId: Schema.String,
  tool: Schema.String,
});

export const FlowObservationRequestSchema = Schema.Struct({
  ownerId: Schema.String,
});

export const FlowObservationSchema = Schema.Struct({
  journal: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
  serverCalls: Schema.Array(
    Schema.Struct({ tool: Schema.String, arguments: Schema.Unknown })
  ),
  gmailWrites: Schema.Array(
    Schema.Struct({
      tool: Schema.String,
      arguments: Schema.Unknown,
      outcome: Schema.String,
    })
  ),
  gmailSent: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
  gmailLabels: Schema.Record(Schema.String, Schema.Array(Schema.String)),
});

export type FlowObservation = typeof FlowObservationSchema.Type;
