import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { inboxEvents } from "../src/personal-agent/storage-schema.ts";
import type { OutcomeLabel } from "../src/personal-agent/storage-values.ts";
import { proactiveMessages } from "../src/proactive/proactive-schema.ts";
import { briefScheduleIdOf, ensureBrief } from "../src/schedule/brief.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { instantOfLocalDueTime } from "../src/time/local-due-time.ts";
import type {
  ObservedOutcomeLabel,
  SeedLabelledFollowUp,
  SeedNextOwnerMessage,
  SeedProactiveMessage,
} from "./eval-contract.ts";
import { localDueTimeAfterDays, ownerZone } from "./owner-clock.ts";

const seededBriefTime = "08:00";

const seededScheduleId = Effect.fnUntraced(function* seededScheduleId({
  kind,
}: Pick<SeedProactiveMessage, "kind">) {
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

interface SentSeed extends Pick<
  SeedProactiveMessage,
  "kind" | "text" | "outcome" | "nextOwnerMessages"
> {
  readonly sentAt: DateTime.Utc;
  readonly label?: OutcomeLabel;
}

const seedSentMessage = Effect.fnUntraced(function* seedSentMessage(
  message: SentSeed
) {
  const { sentAt, label } = message;
  const { database } = yield* AgentStorage;
  const inbox = yield* Inbox;
  const journal = yield* Journal;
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
    ...(label === undefined ? {} : { outcomeLabel: label, kind: message.kind }),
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

const seedProactiveMessage = Effect.fnUntraced(function* seedProactiveMessage({
  sentHoursAgo,
  ...message
}: SeedProactiveMessage) {
  const now = yield* DateTime.now;
  yield* seedSentMessage({
    ...message,
    sentAt: DateTime.subtract(now, { hours: sentHoursAgo }),
  });
});

const seedLabelledFollowUp = Effect.fnUntraced(function* seedLabelledFollowUp({
  text,
  daysAgo,
  localTime,
  useful,
  ownerAnswer,
}: SeedLabelledFollowUp) {
  const timeZone = yield* ownerZone;
  const localSendTime = localDueTimeAfterDays(yield* DateTime.now, timeZone, {
    days: -daysAgo,
    time: localTime,
  });
  yield* seedSentMessage({
    kind: "follow_up",
    text,
    outcome: ownerAnswer === undefined ? "ignored" : "replied",
    sentAt: Option.getOrThrow(instantOfLocalDueTime(localSendTime, timeZone)),
    label: useful ? "useful" : "not_useful",
    ...(ownerAnswer === undefined
      ? {}
      : { nextOwnerMessages: [{ text: ownerAnswer, hoursLater: 1 }] }),
  });
});

const inOneTransaction = <E, R>(seeding: Effect.Effect<void, E, R>) =>
  AgentStorage.pipe(
    Effect.flatMap(({ database }) => database.transaction(() => seeding))
  );

export const seedProactiveMessages = (
  messages: readonly SeedProactiveMessage[]
) =>
  inOneTransaction(
    Effect.forEach(messages, seedProactiveMessage, { discard: true })
  );

export const seedLabelledFollowUps = (
  followUps: readonly SeedLabelledFollowUp[]
) =>
  inOneTransaction(
    Effect.forEach(followUps, seedLabelledFollowUp, { discard: true })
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
