import { Schema } from "effect";

import {
  ChannelMessageIdSchema,
  ClientMessageIdSchema,
  OwnerTextSchema,
} from "./transcript.ts";

export const uploadPath = "/app/files";

export const maxTakenFileBytes = 20 * 1024 * 1024;

export const uploadMetadataField = "metadata";

export const uploadFileField = "file";

const mediaTypeMaxLength = 100;

const WholeNumberSchema = Schema.Int.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0))
);

export const UploadMetadataSchema = Schema.Struct({
  clientMessageId: ClientMessageIdSchema,
  mediaType: Schema.String.pipe(
    Schema.check(Schema.isMaxLength(mediaTypeMaxLength))
  ),
  byteSize: WholeNumberSchema,
  recordedByOwner: Schema.Boolean,
  durationSeconds: Schema.optionalKey(WholeNumberSchema),
  caption: Schema.optionalKey(OwnerTextSchema),
  repliedToChannelMessageId: Schema.optionalKey(ChannelMessageIdSchema),
});

export type UploadMetadata = typeof UploadMetadataSchema.Type;

const UploadMetadataJsonSchema = Schema.fromJsonString(UploadMetadataSchema);

export const uploadMetadataText = Schema.encodeSync(UploadMetadataJsonSchema);

export const uploadMetadataOfText = Schema.decodeUnknownOption(
  UploadMetadataJsonSchema
);

export const UploadStoredSchema = Schema.Struct({
  clientMessageId: ClientMessageIdSchema,
});

export type UploadStored = typeof UploadStoredSchema.Type;

export const UploadRefusalSchema = Schema.Struct({
  refusal: Schema.Literals(["invalid_request"]),
});

export type UploadRefusal = typeof UploadRefusalSchema.Type;
