import type { ModelMessage } from "ai";
import { Schema } from "effect";

import { ModelMessageJsonSchema } from "../model-gateway/model-message-schema.ts";

const decodeMessages = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Array(Schema.String))
);

const decodeMessage = Schema.decodeUnknownSync(ModelMessageJsonSchema);

const encodeMessage = Schema.encodeSync(ModelMessageJsonSchema);

export const encodeGoalJobMessages = (messages: readonly ModelMessage[]) =>
  JSON.stringify(messages.map((message) => encodeMessage(message)));

export const decodeGoalJobMessages = (
  stored: string | null
): readonly ModelMessage[] =>
  stored === null
    ? []
    : decodeMessages(stored).map((message) => decodeMessage(message));
