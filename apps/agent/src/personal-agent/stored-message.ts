import { Effect, Schema } from "effect";

import { ModelMessageJsonSchema } from "../model-gateway/model-message-schema.ts";
import { withCurrentCalls } from "../settings/earlier-setting-calls.ts";

const decodeMessage = Schema.decodeUnknownEffect(ModelMessageJsonSchema);

export const decodeStoredMessage = (message: string) =>
  decodeMessage(message).pipe(Effect.map(withCurrentCalls));
