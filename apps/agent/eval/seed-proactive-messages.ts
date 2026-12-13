import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { inboxEvents } from "../src/personal-agent/storage-schema.ts";
import { proactiveMessages } from "../src/proactive/proactive-schema.ts";
import { briefScheduleIdOf, ensureBrief } from "../src/schedule/brief.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import type {
  ObservedOutcomeLabel,
  SeedNextOwnerMessage,
  SeedProactiveMessage,
} from "./eval-contract.ts";
import { ownerZone } from "./owner-clock.ts";

const seededBriefTime = "08:00";

const seededScheduleId = Effect.fnUntraced(function* seededScheduleId({
  kind,
}: SeedProactiveMessage) {
  const sourceEventId = crypto.randomUUID();
  const schedules = yield* Schedules;
  const journal = yield* Journal;
  if (kind === "brief") {
    const timeZone = yield* ownerZone;
    if (!DateTime.isTimeZoneNamed(timeZone)) {
      return yield* Effect.die("A seeded Brief needs a named time zone");
    }
    yield* ensureBrief(
      { schedules, journal },
      { timeZone, localTime: seededBriefTime, eventId: sourceEventId }
    );
    return Option.getOrThrow(yield* briefScheduleIdOf({ journal }));
  }
  const { schedule } = yield* schedules.set({
    action: { _tag: "RunPrompt", prompt: "Ask the Owner about the matter" },
    setBy: "agent",
    dueAt: DateTime.add(yield* DateTime.now, { days: 365 }),
    sourceEventId,
  });
  return schedule.scheduleId;
});

const receivedAt = Effect.fnUntraced(function* receivedAt(
  eventId: string,
  instant: DateTime.Utc
) {
  const { database } = yield* AgentStorage;
  yield* database
    .update(inboxEvents)
    .set({ receivedAt: DateTime.formatIso(instant), state: "done" })
    .where(eq(inboxEvents.eventId, eventId));
});

const seedNextOwnerMessage = Effect.fnUntraced(function* seedNextOwnerMessage(
  { text, hoursLater, forwardedFrom }: SeedNextOwnerMessage,
  eventId: string,
  messageSentAt: DateTime.Utc
) {
  const inbox = yield* Inbox;
  const sentAt = DateTime.add(messageSentAt, { hours: hoursLater });
  yield* inbox.storeEvent(
    {
      _tag: "OwnerMessage",
      channel: "telegram",
      channelUpdateId: eventId,
      conversationId: eventId,
      channelMessageId: eventId,
      text,
      sentAt: DateTime.formatIso(sentAt),
      ...(forwardedFrom === undefined ? {} : { forwardOrigin: forwardedFrom }),
    },
    eventId
  );
  yield* receivedAt(eventId, sentAt);
});

const seedProactiveMessage = Effect.fnUntraced(function* seedProactiveMessage(
  message: SeedProactiveMessage
) {
  const { database } = yield* AgentStorage;
  const inbox = yield* Inbox;
  const journal = yield* Journal;
  const sentAt = DateTime.subtract(yield* DateTime.now, {
    hours: message.sentHoursAgo,
  });
  const scheduleId = yield* seededScheduleId(message);
  const eventId = Option.getOrThrow(
    yield* inbox.storeEvent({
      _tag: "ScheduleFired",
      scheduleId,
      dueAt: DateTime.formatIso(sentAt),
    })
  );
  yield* receivedAt(eventId, sentAt);
  yield* journal.append({ _tag: "ReplyPlanned", eventId, text: message.text });
  yield* journal.append({ _tag: "SendStarted", eventId });
  yield* journal.append({
    _tag: "ReplySent",
    eventId,
    channelMessageId: eventId,
  });
  yield* database.insert(proactiveMessages).values({
    eventId,
    sentMessageId: eventId,
    openLoopIds: "[]",
    outcome: message.outcome,
    plannedAt: DateTime.formatIso(sentAt),
    sentAt: DateTime.formatIso(sentAt),
    windowEndsAt: DateTime.formatIso(
      DateTime.add(sentAt, {
        milliseconds: defaultBehaviorConfig.proactiveResponseWindowMillis,
      })
    ),
  });
  yield* Effect.forEach(
    message.nextOwnerMessages ?? [],
    (next, index) =>
      seedNextOwnerMessage(next, `${eventId}-next-${index}`, sentAt),
    { discard: true }
  );
});

export const seedProactiveMessages = (
  messages: readonly SeedProactiveMessage[]
) =>
  AgentStorage.pipe(
    Effect.flatMap(({ database }) =>
      database.transaction(() =>
        Effect.forEach(messages, seedProactiveMessage, { discard: true })
      )
    )
  );

export const observeOutcomeLabels = Effect.gen(
  function* observeOutcomeLabelsEffect() {
    const { database } = yield* AgentStorage;
    const journal = yield* Journal;
    const rows = yield* database
      .select()
      .from(proactiveMessages)
      .orderBy(proactiveMessages.sentAt);
    return yield* Effect.forEach(rows, ({ eventId, outcomeLabel }) =>
      journal.readForEvent(eventId).pipe(
        Effect.map((entries): ObservedOutcomeLabel => ({
          label: outcomeLabel,
          text: entries
            .flatMap(({ record }) =>
              record._tag === "ReplyPlanned" ? [record.text] : []
            )
            .join("\n"),
        }))
      )
    );
  }
);
