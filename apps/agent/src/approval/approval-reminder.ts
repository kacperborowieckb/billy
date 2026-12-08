import { and, asc, eq, gt, isNotNull, lte, min } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import { Journal } from "../journal/journal.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  CopyMessageIdsSchema,
  decodePendingApproval,
} from "./pending-approval.ts";
import type { PendingApproval } from "./pending-approval.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";

type Database = AgentStorage["Service"]["database"];

const reminderShareOfLifetime = 0.75;

export const reminderInstantOf = (
  createdAt: DateTime.Utc,
  expiresAt: DateTime.Utc
) =>
  DateTime.add(createdAt, {
    milliseconds: Math.round(
      (DateTime.toEpochMillis(expiresAt) - DateTime.toEpochMillis(createdAt)) *
        reminderShareOfLifetime
    ),
  });

const awaitingReminder = and(
  eq(pendingApprovals.state, "pending"),
  isNotNull(pendingApprovals.remindAt)
);

const awaitingReminderOf = (pendingApprovalId: string) =>
  and(
    eq(pendingApprovals.pendingApprovalId, pendingApprovalId),
    awaitingReminder
  );

export const earliestReminderAt = (database: Database) =>
  database
    .select({ remindAt: min(pendingApprovals.remindAt) })
    .from(pendingApprovals)
    .where(awaitingReminder)
    .pipe(
      Effect.map(([row]) =>
        Option.fromNullishOr(row?.remindAt).pipe(
          Option.map((remindAt) => DateTime.makeUnsafe(remindAt))
        )
      )
    );

export const approvalsDueForReminder = (
  database: Database,
  now: DateTime.Utc
) =>
  database
    .select()
    .from(pendingApprovals)
    .where(
      and(
        awaitingReminder,
        lte(pendingApprovals.remindAt, DateTime.formatIso(now)),
        gt(pendingApprovals.expiresAt, DateTime.formatIso(now))
      )
    )
    .orderBy(asc(pendingApprovals.position))
    .pipe(Effect.map((rows) => rows.map((row) => decodePendingApproval(row))));

export const postponeReminder = (
  database: Database,
  { pendingApprovalId, expiresAt }: PendingApproval,
  until: DateTime.Utc
) =>
  database
    .update(pendingApprovals)
    .set({
      remindAt: DateTime.isLessThan(until, DateTime.makeUnsafe(expiresAt))
        ? DateTime.formatIso(until)
        : null,
    })
    .where(awaitingReminderOf(pendingApprovalId))
    .pipe(Effect.asVoid);

export const claimReminder = (
  database: Database,
  { pendingApprovalId }: PendingApproval
) =>
  database
    .update(pendingApprovals)
    .set({ remindAt: null })
    .where(awaitingReminderOf(pendingApprovalId))
    .returning({ pendingApprovalId: pendingApprovals.pendingApprovalId })
    .pipe(Effect.map((claimed) => claimed.length > 0));

const encodeReminderMessageIds = Schema.encodeSync(
  Schema.fromJsonString(CopyMessageIdsSchema)
);

export interface SentReminder {
  readonly approval: PendingApproval;
  readonly channel: ChannelName;
  readonly messageIds: typeof CopyMessageIdsSchema.Type;
}

export const recordSentReminder = (
  database: Database,
  { approval, channel, messageIds }: SentReminder
) =>
  database.transaction(() =>
    Effect.gen(function* recordSentReminderEffect() {
      const journal = yield* Journal;
      yield* database
        .update(pendingApprovals)
        .set({ reminderMessageIds: encodeReminderMessageIds(messageIds) })
        .where(
          eq(pendingApprovals.pendingApprovalId, approval.pendingApprovalId)
        );
      yield* journal.append({
        _tag: "ApprovalReminded",
        eventId: approval.turnEventId,
        pendingApprovalId: approval.pendingApprovalId,
        channel,
      });
    })
  );
