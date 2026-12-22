import { Schema } from "effect";

export const lookUpEvidenceRoute = "/look-ups/evidence";

export const LookUpEvidenceRequestSchema = Schema.Struct({
  ownerId: Schema.String,
});

const SeenMoveSchema = Schema.Struct({
  askedAt: Schema.Int,
  answeredAt: Schema.Int,
  view: Schema.String,
  hasScreenshot: Schema.Boolean,
  move: Schema.NullOr(
    Schema.Struct({ name: Schema.String, input: Schema.String })
  ),
  text: Schema.String,
  inputTokens: Schema.NullOr(Schema.Number),
  outputTokens: Schema.NullOr(Schema.Number),
  costUsd: Schema.NullOr(Schema.Number),
});

export type SeenMove = typeof SeenMoveSchema.Type;

const PictureSchema = Schema.Struct({
  name: Schema.String,
  caption: Schema.String,
  bytes: Schema.Uint8ArrayFromBase64,
});

export const LookUpEvidenceSchema = Schema.Struct({
  moves: Schema.Array(SeenMoveSchema),
  pictures: Schema.Array(PictureSchema),
});

export type LookUpEvidence = typeof LookUpEvidenceSchema.Type;
