import { Schema } from "effect";

import type { InstanceUrl } from "./pairing.ts";

export const ownerProofTokenPath = "/app/owner-proof-token";

export const ownerProofTokenField = "owner_proof";

export const ownerProofTokenLifetimeSeconds = 120;

const edgePathPattern = /^\/(?!\/)[\w\-.~!$&'()*+,;=:@%/?]*$/u;

export const OwnerProofEdgePathSchema = Schema.String.pipe(
  Schema.check(Schema.isMaxLength(2048), Schema.isPattern(edgePathPattern)),
  Schema.brand("OwnerProofEdgePath")
);

export type OwnerProofEdgePath = typeof OwnerProofEdgePathSchema.Type;

const tokenPattern = /^[\w-]+\.\d+\.[\w-]+\.[\w-]+$/u;

export const OwnerProofTokenSchema = Schema.String.pipe(
  Schema.check(Schema.isMaxLength(256), Schema.isPattern(tokenPattern)),
  Schema.brand("OwnerProofToken")
);

export type OwnerProofToken = typeof OwnerProofTokenSchema.Type;

export const OwnerProofTokenRequestSchema = Schema.Struct({
  edgePath: OwnerProofEdgePathSchema,
});

export type OwnerProofTokenRequest = typeof OwnerProofTokenRequestSchema.Type;

export const IssuedOwnerProofTokenSchema = Schema.Struct({
  token: OwnerProofTokenSchema,
  expiresAt: Schema.String,
});

export type IssuedOwnerProofToken = typeof IssuedOwnerProofTokenSchema.Type;

export const ownerProofTokenRefusals = [
  "invalid_request",
  "not_an_owner_proof_page",
  "too_many_attempts",
  "unavailable",
] as const;

export const OwnerProofTokenRefusalSchema = Schema.Struct({
  refusal: Schema.Literals(ownerProofTokenRefusals),
});

export type OwnerProofTokenRefusal = typeof OwnerProofTokenRefusalSchema.Type;

export const OwnerProofTokenAnswerSchema = Schema.Union([
  IssuedOwnerProofTokenSchema,
  OwnerProofTokenRefusalSchema,
]);

export type OwnerProofTokenAnswer = typeof OwnerProofTokenAnswerSchema.Type;

export const ownerProofPageUrlOf = (
  instanceUrl: InstanceUrl,
  edgePath: OwnerProofEdgePath,
  token: OwnerProofToken
) => {
  const separator = edgePath.includes("?") ? "&" : "?";
  return `${instanceUrl}${edgePath}${separator}${ownerProofTokenField}=${encodeURIComponent(token)}`;
};
