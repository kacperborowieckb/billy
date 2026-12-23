import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";

import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";

export const scheduledTaskRequest =
  "Call Ana about dinner. List my tasks. List my notes.";

export const seedUntrustedHistory = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    async (instance, state) => {
      await instance.runtime.runPromise(Effect.void);
      state.storage.sql.exec(
        "INSERT INTO conversation_messages (event_id, kind, message, trust_level, recorded_at) VALUES ('seeded-untrusted', 'reply', ?, 'untrusted', ?)",
        JSON.stringify({ role: "assistant", content: "Kept a forward." }),
        new Date().toISOString()
      );
    }
  );

export const captureUntrustedNote = async (ownerId: string, text: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        Notes.pipe(
          Effect.flatMap((notes) =>
            notes.capture({
              text,
              source: {
                eventId: "forwarded-event",
                channel: "telegram",
                conversationId: "1",
                channelMessageId: "1",
                trustLevel: "untrusted",
              },
            })
          )
        )
      )
  );
