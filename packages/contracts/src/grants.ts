import { Schema } from "effect";

export const GrantViewSchema = Schema.Struct({
  grantId: Schema.String,
  target: Schema.String,
  service: Schema.String,
  tool: Schema.String,
  uses: Schema.Int,
  lastUsedAt: Schema.optionalKey(Schema.String),
});

export type GrantView = typeof GrantViewSchema.Type;

export const ReadGrantsFrameSchema = Schema.TaggedStruct("ReadGrants", {});

export const RevokeGrantFrameSchema = Schema.TaggedStruct("RevokeGrant", {
  grantId: Schema.String,
});

export const GrantsFrameSchema = Schema.TaggedStruct("Grants", {
  grants: Schema.Array(GrantViewSchema),
});

export type GrantsFrame = typeof GrantsFrameSchema.Type;
