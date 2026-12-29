import { Effect } from "effect";
import type { Schema } from "effect";

import { storedContactDetailMask } from "../contact-details/contact-detail-mask.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { withChangedText } from "../schema-text.ts";
import { Redactor } from "../tracing/redactor.ts";

export const storedTextCleaner = Effect.gen(
  function* storedTextCleanerEffect() {
    const { redact } = yield* Redactor;
    const { database } = yield* AgentStorage;
    const mask = yield* storedContactDetailMask(database);
    const cleanText: TextMask =
      mask === undefined ? redact : (text) => mask(redact(text));
    return cleanText;
  }
);

export const cleanedJsonOf = <Answer extends Schema.Top>(
  schema: Answer,
  answer: Answer["Type"],
  cleanText: TextMask
) => JSON.stringify(withChangedText(schema.ast, answer, cleanText));
