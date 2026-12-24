import { Schema } from "effect";

export const base64OfBytes = Schema.encodeSync(Schema.Uint8ArrayFromBase64);
