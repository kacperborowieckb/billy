import { Schema } from "effect";

export const openLiveViewPath = "/live/open";

export const watchLiveViewPath = "/live/watch";

export const stopLiveViewPath = "/live/stop";

export const jobIdParameter = "job";

export const watchPassScheme = "live ";

export const longestWatchWaitMillis = 2000;

const LiveJobIdSchema = Schema.String.pipe(Schema.check(Schema.isUUID()));

const longestPictureId = 64;

export const WatchLiveViewRequestSchema = Schema.Struct({
  jobId: LiveJobIdSchema,
  seenPictureId: Schema.optionalKey(
    Schema.String.pipe(Schema.check(Schema.isMaxLength(longestPictureId)))
  ),
});

export type WatchLiveViewRequest = typeof WatchLiveViewRequestSchema.Type;

export const LivePictureSchema = Schema.Struct({
  pictureId: Schema.String,
  takenAtMillis: Schema.Number,
  jpegBase64: Schema.optionalKey(Schema.String),
});

export type LivePicture = typeof LivePictureSchema.Type;

export const LiveViewSchema = Schema.Union([
  Schema.TaggedStruct("Live", {
    line: Schema.String,
    hasSendStarted: Schema.Boolean,
    picture: Schema.optionalKey(LivePictureSchema),
  }),
  Schema.TaggedStruct("NoBrowser", {
    text: Schema.String,
    hasSendStarted: Schema.Boolean,
  }),
  Schema.TaggedStruct("Ended", { text: Schema.String }),
]);

export type LiveView = typeof LiveViewSchema.Type;

export const WatchLiveViewAnswerSchema = Schema.Struct({
  view: LiveViewSchema,
  watchPass: Schema.optionalKey(Schema.String),
});

export type WatchLiveViewAnswer = typeof WatchLiveViewAnswerSchema.Type;

export const StopLiveViewRequestSchema = Schema.Struct({
  jobId: LiveJobIdSchema,
});

export type StopLiveViewRequest = typeof StopLiveViewRequestSchema.Type;

export const StopLiveViewAnswerSchema = Schema.Struct({ text: Schema.String });

export type StopLiveViewAnswer = typeof StopLiveViewAnswerSchema.Type;

export const liveViewRefusals = [
  "invalid_request",
  "not_allowed",
  "no_such_job",
  "too_many_attempts",
] as const;

export type LiveViewRefusal = (typeof liveViewRefusals)[number];
