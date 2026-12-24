import { Schema } from "effect";

export const openPagePath = "/pages/open";

export const lastPageValuesPath = "/pages/last-values";

export const currentPageSourcePath = "/pages/source";

export const listPagesPath = "/pages/list";

export const pageIdParameter = "page";

export const BillyPageIdSchema = Schema.String.pipe(
  Schema.check(Schema.isUUID())
);

export const pageSourceNamePattern = /^[a-z][A-Za-z0-9_]{0,39}$/u;

export const PageSourceNameSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(pageSourceNamePattern))
);

export const PageSourceSchema = Schema.Struct({
  label: Schema.String,
  data: Schema.Json,
  readAt: Schema.String,
  problem: Schema.optionalKey(Schema.String),
});

export type PageSource = typeof PageSourceSchema.Type;

export const LastPageValuesRequestSchema = Schema.Struct({
  pageId: BillyPageIdSchema,
});

export type LastPageValuesRequest = typeof LastPageValuesRequestSchema.Type;

export const LastPageValuesSchema = Schema.Struct({
  pageId: BillyPageIdSchema,
  version: Schema.Int,
  drawing: Schema.Struct({
    name: Schema.String,
    layout: Schema.String,
    sources: Schema.Record(Schema.String, PageSourceSchema),
    locale: Schema.String,
    timeZone: Schema.String,
  }),
});

export type LastPageValues = typeof LastPageValuesSchema.Type;

export const CurrentPageSourceRequestSchema = Schema.Struct({
  pageId: BillyPageIdSchema,
  version: Schema.Int,
  source: PageSourceNameSchema,
});

export type CurrentPageSourceRequest =
  typeof CurrentPageSourceRequestSchema.Type;

export const CurrentPageSourceSchema = Schema.Struct({
  source: PageSourceSchema,
});

export type CurrentPageSource = typeof CurrentPageSourceSchema.Type;

export const BillyPageSummarySchema = Schema.Struct({
  pageId: BillyPageIdSchema,
  name: Schema.String,
  lastUsedAt: Schema.String,
});

export type BillyPageSummary = typeof BillyPageSummarySchema.Type;

export const PageListSchema = Schema.Struct({
  pages: Schema.Array(BillyPageSummarySchema),
});

export type PageList = typeof PageListSchema.Type;

export const pageRefusals = [
  "invalid_request",
  "not_allowed",
  "no_such_page",
  "too_many_attempts",
] as const;

export type PageRefusal = (typeof pageRefusals)[number];

export const PageRefusalSchema = Schema.Struct({
  refusal: Schema.Literals(pageRefusals),
});
