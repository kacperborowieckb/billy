import { and, between, eq, ne, or } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { ModelMessageJsonSchema } from "../model-gateway/model-message-schema.ts";
import type { TrustLevel } from "../notes/note.ts";
import { withCurrentCalls } from "../settings/earlier-setting-calls.ts";
import type { SentConversationRows } from "../tracing/traced-request.ts";
import { codeStatusMessageOf } from "./approval-status-row.ts";
import { conversationMessages } from "./conversation-schema.ts";
import type { ConversationRow, StoredConversationRow } from "./conversation.ts";
import type { ConversationRowKind } from "./storage-values.ts";

const decodeStoredMessage = Schema.decodeUnknownEffect(ModelMessageJsonSchema);

const decodeMessage = (message: string) =>
  decodeStoredMessage(message).pipe(Effect.map(withCurrentCalls));

export const decodedRows = (
  rows: readonly {
    readonly kind: ConversationRowKind;
    readonly message: string;
    readonly trustLevel: TrustLevel;
    readonly sourceConnections: readonly string[];
  }[]
) =>
  Effect.all(
    rows.map(({ message, ...row }) =>
      decodeMessage(message).pipe(
        Effect.map((decoded): ConversationRow => ({
          ...row,
          message: decoded,
        }))
      )
    )
  ).pipe(Effect.orDie);

export const summaryFirst = <
  Row extends { readonly kind: ConversationRowKind },
>(
  rows: readonly Row[]
) => [
  ...rows.filter((row) => row.kind === "summary"),
  ...rows.filter((row) => row.kind !== "summary"),
];

export const storedRowsOf = (
  rows: readonly (typeof conversationMessages.$inferSelect)[]
) =>
  Effect.all(
    summaryFirst(rows).map((row) =>
      decodeMessage(row.message).pipe(
        Effect.map((message): StoredConversationRow => ({
          sequence: row.sequence,
          eventId: row.eventId,
          kind: row.kind,
          trustLevel: row.trustLevel,
          sourceConnections: row.sourceConnections,
          message:
            row.kind === "approval_status"
              ? codeStatusMessageOf(message)
              : message,
        }))
      )
    )
  ).pipe(Effect.orDie);

export const sentRowsCondition = ({
  summarySequence,
  firstSequence,
  lastSequence,
}: SentConversationRows): SQL | undefined =>
  or(
    summarySequence === null
      ? undefined
      : eq(conversationMessages.sequence, summarySequence),
    firstSequence === null || lastSequence === null
      ? undefined
      : and(
          ne(conversationMessages.kind, "summary"),
          between(conversationMessages.sequence, firstSequence, lastSequence)
        )
  );
