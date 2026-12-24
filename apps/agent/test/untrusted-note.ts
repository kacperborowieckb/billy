import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";

import { Notes } from "../src/notes/notes.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";

export const readUntrustedNote = {
  callTool: searchNotesToolName,
  input: { query: "Ana writes" },
} as const;

export const keepUntrustedNote = async (ownerId: string, text: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        Notes.pipe(
          Effect.flatMap((notes) =>
            notes.capture({
              text: `Ana writes: ${text}`,
              source: {
                eventId: "mail",
                channel: "telegram",
                conversationId: "1",
                channelMessageId: "1",
                trustLevel: "untrusted",
              },
            })
          ),
          Effect.asVoid
        )
      )
  );
