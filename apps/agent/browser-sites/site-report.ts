import { Schema } from "effect";

export const siteListRoute = "/site-list";

export const EngineNameSchema = Schema.Literals(["computer", "browser-run"]);
export type EngineName = typeof EngineNameSchema.Type;

export const SiteListRequestSchema = Schema.Struct({
  engine: EngineNameSchema,
  sites: Schema.Array(Schema.String),
});

const SiteVerdictSchema = Schema.Struct({
  result: Schema.Literals(["opened", "blocked", "failed"]),
  reason: Schema.String,
});
export type SiteVerdict = typeof SiteVerdictSchema.Type;

export interface LoadedPage {
  readonly status: number | undefined;
  readonly title: string;
  readonly text: string;
  readonly screenshot: string;
}

const SiteLineSchema = Schema.Struct({
  kind: Schema.Literal("site"),
  url: Schema.String,
  ...SiteVerdictSchema.fields,
  status: Schema.optional(Schema.Number),
  title: Schema.optional(Schema.String),
  screenshot: Schema.optional(Schema.String),
  seconds: Schema.Number,
});

const ConnectionLineSchema = Schema.Struct({
  kind: Schema.Literal("connection"),
  event: Schema.Literals(["opened", "dropped", "closed"]),
  detail: Schema.String,
  atSeconds: Schema.Number,
});

export const ReportLineSchema = Schema.Union([
  SiteLineSchema,
  ConnectionLineSchema,
]);
export type ReportLine = typeof ReportLineSchema.Type;
