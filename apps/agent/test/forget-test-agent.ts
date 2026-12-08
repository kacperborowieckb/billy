import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { expect, vi } from "vitest";

import type { NoteSource } from "../src/notes/note.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { fakeTelegram } from "./fakes.ts";
import { pressUpdate, telegramWebhook } from "./telegram-requests.ts";

export const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

export const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

export const execute = async (ownerId: string, statements: readonly string[]) =>
  runInDurableObject(await agentOf(ownerId), (_, state) => {
    for (const statement of statements) {
      state.storage.sql.exec(statement);
    }
  });

const sourceOf = (eventId: string): NoteSource => ({
  eventId,
  channel: "telegram",
  conversationId: "1",
  channelMessageId: eventId,
  trustLevel: "owner",
});

export const keepNote = async (
  ownerId: string,
  text: string,
  eventId: string
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Notes.pipe(
        Effect.flatMap((notes) =>
          notes.capture({ text, source: sourceOf(eventId) })
        )
      )
    )
  );

export const noteIdOf = async (ownerId: string, text: string) => {
  const [row] = await rowsOf<{ note_id: string }>(
    ownerId,
    `SELECT note_id FROM notes WHERE text = '${text}'`
  );
  return row?.note_id ?? "";
};

export const conversationRow = (
  eventId: string,
  message: string,
  kind = "step"
) =>
  `INSERT INTO conversation_messages (event_id, kind, message, trust_level, recorded_at) VALUES ('${eventId}', '${kind}', '${JSON.stringify({ role: "assistant", content: message }).replaceAll("'", "''")}', 'owner', '2026-12-01T10:00:00.000Z')`;

export const everyStoreText = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) => {
    const { sql } = state.storage;
    const tables = sql
      .exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'notes_fts_%'"
      )
      .toArray();
    return tables.flatMap(({ name }) =>
      sql
        .exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${name}`)
        .toArray()
        .filter(
          (row) => !(name === "journal_entries" && row.kind === "Forgotten")
        )
        .map((row) => `${name}: ${JSON.stringify(row)}`)
    );
  });

export const waitForReplies = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(count), {
    timeout: 10_000,
  });

export const tapApprove = (
  userId: number,
  approval: { pendingApprovalId: string; messageId: number }
) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data: `approve:${approval.pendingApprovalId}`,
      messageId: approval.messageId,
    })
  );
