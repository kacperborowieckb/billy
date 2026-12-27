import { Schema } from "effect";

import { BrowserLookSchema } from "../src/browser/browser-look.ts";
import {
  BookingRecordSchema,
  SiteSwitchSchema,
} from "./booking-site/booking-record.ts";
import { ways } from "./booking-site/senders.ts";

export const lookRoute = "/look";
export const contractRoute = "/contract";
export const siteListRoute = "/site-list";
export const bookingRoute = "/booking";
export const sendersRoute = "/senders";

export const LookRequestSchema = Schema.Struct({
  url: Schema.String,
  screenshot: Schema.Boolean,
});

export const LookAnswerSchema = Schema.Struct({
  engine: Schema.Struct({
    name: Schema.String,
    hourCostUsd: Schema.Number,
    signsRequests: Schema.Boolean,
    failureReasons: Schema.Array(Schema.String),
  }),
  look: BrowserLookSchema,
});

export type LookAnswer = typeof LookAnswerSchema.Type;

export const ContractLineSchema = Schema.Struct({
  check: Schema.String,
  passed: Schema.Boolean,
  detail: Schema.optionalKey(Schema.String),
});

export type ContractLine = typeof ContractLineSchema.Type;

export const BookingRequestSchema = Schema.Struct({
  switches: Schema.Array(SiteSwitchSchema),
});

export const SendersRequestSchema = Schema.Struct({
  ways: Schema.Array(Schema.Literals(ways)),
});

export const BookingLineSchema = Schema.Struct({
  ...ContractLineSchema.fields,
  record: BookingRecordSchema,
});

export type BookingLine = typeof BookingLineSchema.Type;

export const SiteListRequestSchema = Schema.Struct({
  sites: Schema.Array(Schema.String),
});

const SiteVerdictSchema = Schema.Struct({
  result: Schema.Literals(["opened", "blocked", "failed"]),
  reason: Schema.String,
});

export type SiteVerdict = typeof SiteVerdictSchema.Type;

export const SiteLineSchema = Schema.Struct({
  url: Schema.String,
  ...SiteVerdictSchema.fields,
  status: Schema.optionalKey(Schema.Number),
  screenshot: Schema.optionalKey(Schema.Uint8ArrayFromBase64),
  seconds: Schema.Number,
});

export type SiteLine = typeof SiteLineSchema.Type;
