import { Schema } from "effect";

export const openPagePath = "/pages/open";

export const lastPageValuesPath = "/pages/last-values";

export const currentPageSourcePath = "/pages/source";

export const sharePagePath = "/pages/share";

export const askAboutPagePath = "/pages/ask";

export const listPagesPath = "/pages/list";

export const updatePagePath = "/pages/update";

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

export const PageUpdateStateSchema = Schema.Struct({
  status: Schema.Literals(["ready", "running"]),
  problem: Schema.optionalKey(Schema.String),
});

export type PageUpdateState = typeof PageUpdateStateSchema.Type;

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
  update: Schema.optionalKey(PageUpdateStateSchema),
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

export const pageCopyForms = ["pdf", "picture", "csv"] as const;

export type PageCopyForm = (typeof pageCopyForms)[number];

const ShownSourceSchema = Schema.Struct({
  readAt: Schema.String,
  problem: Schema.optionalKey(Schema.String),
});

export type ShownSource = typeof ShownSourceSchema.Type;

export const SharePageRequestSchema = Schema.Struct({
  pageId: BillyPageIdSchema,
  version: Schema.Int,
  form: Schema.Literals(pageCopyForms),
  shown: Schema.Record(PageSourceNameSchema, ShownSourceSchema),
});

export type SharePageRequest = typeof SharePageRequestSchema.Type;

export const SharePageAnswerSchema = Schema.Union([
  Schema.TaggedStruct("SentToChat", {}),
  Schema.TaggedStruct("Copied", {
    filename: Schema.String,
    base64: Schema.String,
  }),
  Schema.TaggedStruct("NotCopied", { reason: Schema.String }),
]);

export type SharePageAnswer = typeof SharePageAnswerSchema.Type;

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

export const UpdatePageRequestSchema = Schema.Struct({
  pageId: BillyPageIdSchema,
});

export type UpdatePageRequest = typeof UpdatePageRequestSchema.Type;

export const UpdatePageAnswerSchema = Schema.Struct({
  update: PageUpdateStateSchema,
});

export type UpdatePageAnswer = typeof UpdatePageAnswerSchema.Type;

export const AskAboutPageRequestSchema = Schema.Struct({
  pageId: BillyPageIdSchema,
});

export type AskAboutPageRequest = typeof AskAboutPageRequestSchema.Type;

export const AskAboutPageAnswerSchema = Schema.Struct({
  asked: Schema.Boolean,
});

export type AskAboutPageAnswer = typeof AskAboutPageAnswerSchema.Type;

const pageReplyTargetPrefix = "page:";

const isPageId = Schema.is(BillyPageIdSchema);

export const pageReplyTargetOf = (pageId: string) =>
  `${pageReplyTargetPrefix}${pageId}`;

export const pageIdOfReplyTarget = (target: string): string | undefined => {
  if (!target.startsWith(pageReplyTargetPrefix)) {
    return undefined;
  }
  const pageId = target.slice(pageReplyTargetPrefix.length);
  return isPageId(pageId) ? pageId : undefined;
};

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
