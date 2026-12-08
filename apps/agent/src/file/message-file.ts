import { Schema } from "effect";

import { trustLevels } from "../personal-agent/storage-values.ts";
import { extractStates } from "./file.ts";

export const fileRefusals = ["too_large_to_take", "not_downloaded"] as const;

export type FileRefusal = (typeof fileRefusals)[number];

export const MessageFileSchema = Schema.Struct({
  fileId: Schema.String,
  extractState: Schema.Literals(extractStates),
  trustLevel: Schema.Literals(trustLevels),
  extract: Schema.NullOr(Schema.String),
});

export type MessageFile = typeof MessageFileSchema.Type;
