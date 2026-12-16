import { and, eq, gt, lte, max, min, sql } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { forgottenText } from "../forget/forget-stub.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import type { MessageInReview } from "../night-review/memory-change-check.ts";
import type { ReviewedMessage } from "../night-review/memory-review-request.ts";
import {
  inReview,
  newOwnerMessages,
  ownerReplyBefore,
} from "../night-review/reviewed-messages.ts";
import { Notes } from "../notes/notes.ts";
import { defaultSearchLimit } from "../notes/search-notes-tool.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents, schedules } from "../personal-agent/storage-schema.ts";
import { Profile } from "../profile/profile.ts";
import { actionColumnOfTag } from "../schedule/schedule-action.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { startOfLocalDay } from "../time/start-of-local-day.ts";
import { Redactor } from "../tracing/redactor.ts";
import type { ReminderCheckRequest } from "./reminder-check-request.ts";

const isOwnerMessage = eq(inboxEvents.kind, "OwnerMessage");

const newestSettledOwnerMessage = Effect.gen(
  function* newestSettledOwnerMessageEffect() {
    const { database } = yield* AgentStorage;
    const [waiting] = yield* database
      .select({ sequence: min(inboxEvents.sequence) })
      .from(inboxEvents)
      .where(and(isOwnerMessage, eq(inboxEvents.state, "pending")));
    if (typeof waiting?.sequence === "number") {
      return waiting.sequence - 1;
    }
    const [newest] = yield* database
      .select({ sequence: max(inboxEvents.sequence) })
      .from(inboxEvents)
      .where(isOwnerMessage);
    return newest?.sequence ?? 0;
  }
);

export const hasOwnerMessageAfter = Effect.fnUntraced(
  function* hasOwnerMessageAfter(sequence: number) {
    const { database } = yield* AgentStorage;
    const newer = yield* database
      .select({ eventId: inboxEvents.eventId })
      .from(inboxEvents)
      .where(and(isOwnerMessage, gt(inboxEvents.sequence, sequence)))
      .limit(1);
    return newer.length > 0;
  }
);

const sameReminderFiredSince = Effect.fnUntraced(
  function* sameReminderFiredSince(instant: DateTime.Utc, text: string) {
    const { database } = yield* AgentStorage;
    const fired = yield* database
      .select({ eventId: inboxEvents.eventId })
      .from(inboxEvents)
      .innerJoin(schedules, eq(schedules.scheduleId, inboxEvents.scheduleId))
      .where(
        and(
          eq(inboxEvents.kind, "ScheduleFired"),
          gt(inboxEvents.receivedAt, DateTime.formatIso(instant)),
          eq(schedules.action, actionColumnOfTag("SendText")),
          sql`lower(${schedules.text}) = lower(${text})`
        )
      )
      .limit(1);
    return fired.length > 0;
  }
);

const newestMessageReceivedBy = Effect.fnUntraced(
  function* newestMessageReceivedBy(instant: DateTime.Utc) {
    const { database } = yield* AgentStorage;
    const [row] = yield* database
      .select({ sequence: max(inboxEvents.sequence) })
      .from(inboxEvents)
      .where(
        and(
          isOwnerMessage,
          lte(inboxEvents.receivedAt, DateTime.formatIso(instant))
        )
      );
    return row?.sequence ?? 0;
  }
);

const messagesAboutThisOccurrence = Effect.fnUntraced(
  function* messagesAboutThisOccurrence(
    { nextDueAt, changedAt, repeat }: Schedule,
    text: string,
    through: number
  ) {
    if (yield* sameReminderFiredSince(changedAt, text)) {
      return [];
    }
    const since =
      repeat === undefined
        ? changedAt
        : DateTime.max(changedAt, startOfLocalDay(nextDueAt, repeat.timeZone));
    return yield* newOwnerMessages({
      after: yield* newestMessageReceivedBy(since),
      through,
    });
  }
);

interface ShownMessages {
  readonly messages: ReadonlyMap<string, MessageInReview>;
  readonly shown: readonly ReviewedMessage[];
}

const newestMessagesWithin = Effect.fnUntraced(function* newestMessagesWithin(
  events: Effect.Success<ReturnType<typeof newOwnerMessages>>,
  timeZone: DateTime.TimeZone,
  tokenLimit: number
) {
  const { redact } = yield* Redactor;
  const newestFirst: {
    readonly reviewed: MessageInReview;
    readonly message: Omit<ReviewedMessage, "id">;
  }[] = [];
  let tokens = 0;
  for (const event of events.toReversed()) {
    const reviewed = yield* inReview(event);
    const earlierReply = yield* ownerReplyBefore(reviewed.turnEventId);
    tokens += estimatedTokensOf(
      [event.text, ...Option.toArray(earlierReply)].join("\n")
    );
    if (tokens > tokenLimit) {
      break;
    }
    newestFirst.push({
      reviewed,
      message: {
        sentAt: localTimeOf(DateTime.makeUnsafe(event.sentAt), timeZone),
        text: redact(event.text),
        ...(Option.isSome(earlierReply)
          ? { earlierReply: redact(earlierReply.value) }
          : {}),
      },
    });
  }
  const withIds = newestFirst
    .toReversed()
    .map((entry, index) => ({ id: `m${index + 1}`, ...entry }));
  return {
    messages: new Map(withIds.map(({ id, reviewed }) => [id, reviewed])),
    shown: withIds.map(({ id, message }) => ({ id, ...message })),
  } satisfies ShownMessages;
});

const ownNotesFor = Effect.fnUntraced(function* ownNotesFor(
  { noteId, openLoopIds }: Schedule,
  text: string
) {
  const notes = yield* Notes;
  const { redact } = yield* Redactor;
  const linked = yield* notes.byIds([
    ...(noteId === undefined ? [] : [noteId]),
    ...openLoopIds,
  ]);
  const found = yield* notes.search({
    query: text,
    limit: defaultSearchLimit,
  });
  return [
    ...new Map(
      [...linked, ...found].map((note) => [note.noteId, note])
    ).values(),
  ]
    .filter(
      (note) => note.trustLevel === "owner" && note.text !== forgottenText
    )
    .map((note) => redact(note.text));
});

export interface ReminderCheckInput {
  readonly request: ReminderCheckRequest;
  readonly messages: ReadonlyMap<string, MessageInReview>;
  readonly ownerMessagesThrough: number;
}

export const reminderCheckInputOf = Effect.fnUntraced(
  function* reminderCheckInputOf(
    behavior: BehaviorConfig,
    reminder: Schedule,
    text: string
  ) {
    const { redact } = yield* Redactor;
    const timeZone = (yield* ownerTimeZone(behavior)).pipe(
      Option.getOrElse(() => DateTime.zoneMakeOffset(0))
    );
    const ownerMessagesThrough = yield* newestSettledOwnerMessage;
    const { messages, shown } = yield* newestMessagesWithin(
      yield* messagesAboutThisOccurrence(reminder, text, ownerMessagesThrough),
      timeZone,
      behavior.compactionHistoryTokenLimit
    );
    const profile = yield* (yield* Profile).read;
    return {
      request: {
        reminder: {
          text: redact(text),
          due: localTimeOf(reminder.nextDueAt, timeZone),
          repeats: reminder.repeat !== undefined,
        },
        now: localTimeOf(yield* DateTime.now, timeZone),
        notes: yield* ownNotesFor(reminder, text),
        profileFacts: profile
          .filter(({ kind }) => kind === "fact")
          .map((fact) => redact(fact.text)),
        ownerMessages: shown,
      },
      messages,
      ownerMessagesThrough,
    } satisfies ReminderCheckInput;
  }
);
