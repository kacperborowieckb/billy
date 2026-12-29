import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";

import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";

export const readUntrustedNote = {
  callTool: notesToolName,
  input: { op: "search", query: "Ana writes" },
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
