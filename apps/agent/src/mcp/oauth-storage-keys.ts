import { Option, Schema } from "effect";

import { hubKeyPrefixes } from "./hub-key-prefixes.ts";

export const pendingOAuthKeyPrefix = hubKeyPrefixes.pendingOAuth;

export const usedProofKeyPrefix = hubKeyPrefixes.usedProof;

export const settledOAuthKeyPrefix = hubKeyPrefixes.settledOAuth;

export const SettledOAuthSchema = Schema.Struct({
  ownerId: Schema.String,
  catalogId: Schema.String,
  issuer: Schema.String,
  issuerIsRequired: Schema.Boolean,
  accountLabel: Schema.optionalKey(Schema.String),
  expiresAtMillis: Schema.Number,
});

export type SettledOAuth = typeof SettledOAuthSchema.Type;

export const settledOAuthOf = (stored: unknown) =>
  Option.getOrUndefined(Schema.decodeUnknownOption(SettledOAuthSchema)(stored));

const decodeExpiry = Schema.decodeUnknownOption(Schema.Number);

export const expiryOf = (stored: unknown) =>
  Option.getOrUndefined(decodeExpiry(stored));

const decodeConnectionRecord = Schema.decodeUnknownOption(
  Schema.Literals(["ready", "needs_sign_in"])
);

export const connectionRecordKey = (catalogId: string) =>
  `${hubKeyPrefixes.connection}${catalogId}`;

export type HubConnectionState = "ready" | "needs_sign_in";

export const hubConnectionStateOf = (
  stored: unknown
): HubConnectionState | undefined =>
  stored === true
    ? "ready"
    : Option.getOrUndefined(decodeConnectionRecord(stored));

export const lastErrorKey = (catalogId: string) =>
  `${hubKeyPrefixes.lastError}${catalogId}`;

export const McpLastErrorSchema = Schema.Struct({
  phase: Schema.Literals(["token_exchange", "connect", "refresh", "request"]),
  reason: Schema.Literals([
    "invalid_grant",
    "no_refresh_token",
    "no_token_endpoint",
    "unauthorized",
    "insufficient_scope",
    "sign_in_changed",
    "operator_client_unavailable",
    "unavailable",
    "failed",
  ]),
  httpStatus: Schema.optionalKey(Schema.Number),
  atMillis: Schema.Number,
});

export type McpLastError = typeof McpLastErrorSchema.Type;

export const lastErrorOf = (stored: unknown) =>
  Option.getOrUndefined(Schema.decodeUnknownOption(McpLastErrorSchema)(stored));

export const latestExchangeKey = (catalogId: string) =>
  `${hubKeyPrefixes.latestExchange}${catalogId}`;

export const removalMarkerKey = (catalogId: string) =>
  `${hubKeyPrefixes.removalMarker}${catalogId}`;

const decodeRemovalMarker = Schema.decodeUnknownOption(
  Schema.Literals(["pending", "revoked", "failed", "not_attempted"])
);

export const removalMarkerOf = (stored: unknown) =>
  Option.getOrUndefined(decodeRemovalMarker(stored));
