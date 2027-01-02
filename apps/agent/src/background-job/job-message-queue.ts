import { and, eq, inArray } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobMessages } from "./background-job-schema.ts";
import type { JobMessageKind } from "./background-job-values.ts";
import type { JobMessageItem } from "./job-message-items.ts";

export interface JobMessage {
  readonly kind: JobMessageKind;
  readonly text: string;
  readonly approvalsEventId?: string;
  readonly items?: readonly JobMessageItem[] | null;
}

export interface QueuedJobMessage extends JobMessage {
  readonly trustLevel: TrustLevel;
  readonly fileId?: string | null;
  readonly answersTap?: boolean;
}

const jobMessageIdPrefix = "job-message:";

const jobMessageIdOf = (jobId: string) =>
  `${jobMessageIdPrefix}${jobId}:${crypto.randomUUID()}`;

export const jobIdOfMessageId = (messageId: string) =>
  messageId.startsWith(jobMessageIdPrefix)
    ? messageId.slice(jobMessageIdPrefix.length, messageId.lastIndexOf(":"))
    : undefined;

export const jobMessageQueueOf = (
  database: AgentStorage["Service"]["database"]
) =>
  Effect.fnUntraced(function* insertMessage(
    jobId: string,
    {
      kind,
      text,
      approvalsEventId,
      trustLevel,
      fileId = null,
      items = null,
      answersTap = false,
    }: QueuedJobMessage
  ) {
    yield* database.insert(backgroundJobMessages).values({
      messageId: jobMessageIdOf(jobId),
      jobId,
      kind,
      text,
      approvalsEventId: approvalsEventId ?? null,
      trustLevel,
      sendAt: DateTime.formatIso(yield* DateTime.now),
      state: "waiting",
      fileId,
      items,
      answersTap,
    });
  });

export const takeBackCardMessagesOf =
  (database: AgentStorage["Service"]["database"]) =>
  (jobId: string, approvalsEventIds: readonly string[]) =>
    database.transaction(() =>
      Effect.gen(function* takeBackCardMessages() {
        const ofCards = and(
          eq(backgroundJobMessages.jobId, jobId),
          eq(backgroundJobMessages.kind, "cards"),
          inArray(backgroundJobMessages.approvalsEventId, [
            ...approvalsEventIds,
          ])
        );
        yield* database
          .delete(backgroundJobMessages)
          .where(and(ofCards, eq(backgroundJobMessages.answersTap, false)));
        yield* database
          .update(backgroundJobMessages)
          .set({ kind: "form", approvalsEventId: null })
          .where(ofCards);
      })
    );

export type InsertJobMessage = ReturnType<typeof jobMessageQueueOf>;
