import { and, eq } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobMessages } from "./background-job-schema.ts";
import { jobRetryMinutes } from "./job-alarm.ts";
import { itemsOf } from "./job-message-text.ts";
import type { JobMessageRow } from "./job-message-text.ts";

type Database = AgentStorage["Service"]["database"];

const retryInterval = { minutes: jobRetryMinutes } as const;

export const claimJobMessage = (
  database: Database,
  { messageId, state, sendAt }: JobMessageRow,
  now: DateTime.Utc
) =>
  database
    .update(backgroundJobMessages)
    .set({
      state: "sending",
      sendAt: DateTime.formatIso(DateTime.add(now, retryInterval)),
    })
    .where(
      and(
        eq(backgroundJobMessages.messageId, messageId),
        eq(backgroundJobMessages.state, state),
        eq(backgroundJobMessages.sendAt, sendAt)
      )
    )
    .returning({ messageId: backgroundJobMessages.messageId })
    .pipe(Effect.map((rows) => rows.length > 0));

export const sendAgainLater = Effect.fnUntraced(function* sendAgainLater(
  database: Database,
  { messageId }: JobMessageRow,
  now: DateTime.Utc
) {
  yield* database
    .update(backgroundJobMessages)
    .set({
      state: "waiting",
      sendAt: DateTime.formatIso(DateTime.add(now, retryInterval)),
    })
    .where(eq(backgroundJobMessages.messageId, messageId));
});

export const recordItemSent = (
  database: Database,
  message: JobMessageRow,
  itemsSent: number
) =>
  itemsSent === itemsOf(message).length
    ? database
        .delete(backgroundJobMessages)
        .where(eq(backgroundJobMessages.messageId, message.messageId))
    : database
        .update(backgroundJobMessages)
        .set({ itemsSent })
        .where(eq(backgroundJobMessages.messageId, message.messageId));

export const isStillQueued = (
  database: Database,
  { messageId }: JobMessageRow
) =>
  database
    .select({ messageId: backgroundJobMessages.messageId })
    .from(backgroundJobMessages)
    .where(eq(backgroundJobMessages.messageId, messageId))
    .pipe(Effect.map((rows) => rows.length > 0));
