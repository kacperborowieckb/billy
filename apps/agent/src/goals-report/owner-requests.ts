import { and, asc, eq, gte, isNotNull, lt, min } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import { proactiveMessages } from "../proactive/proactive-schema.ts";
import type { RequestComparison, RequestWeek } from "./goals-report-schema.ts";
import {
  baselinePeriodOf,
  measuredPeriodOf,
  reportWeeksOf,
  weeksAfterRelease,
  weeksBeforeRelease,
} from "./report-period.ts";
import type { ReportPeriod } from "./report-period.ts";

const targetDropPercent = 25;

interface OwnerBurst {
  readonly receivedAt: string;
  readonly isAnswer: boolean;
}

const turnEventIdsOfLaterMessages = Effect.fnUntraced(
  function* turnEventIdsOfLaterMessages() {
    const journal = yield* Journal;
    const entries = yield* journal.readOfKind("AnsweredByTurn");
    return new Map(
      entries.flatMap(({ record }) =>
        record._tag === "AnsweredByTurn"
          ? [[record.eventId, record.turnEventId] as const]
          : []
      )
    );
  }
);

const billyStartedMessages = Effect.fnUntraced(
  function* billyStartedMessages() {
    const { database } = yield* AgentStorage;
    const rows = yield* database
      .select({
        eventId: proactiveMessages.eventId,
        sentMessageId: proactiveMessages.sentMessageId,
        connectedEventId: proactiveMessages.connectedEventId,
      })
      .from(proactiveMessages)
      .where(isNotNull(proactiveMessages.sentAt));
    const eventIds = new Set(rows.map((row) => row.eventId));
    const journal = yield* Journal;
    const earlierPartIds = (yield* journal.readOfKind("ReplySent")).flatMap(
      ({ record }) =>
        record._tag === "ReplySent" && eventIds.has(record.eventId)
          ? (record.earlierChannelMessageIds ?? [])
          : []
    );
    return {
      sentMessageIds: new Set([
        ...rows.map((row) => row.sentMessageId),
        ...earlierPartIds,
      ]),
      connectedEventIds: new Set(rows.map((row) => row.connectedEventId)),
    };
  }
);

const ownerBurstsIn = Effect.fnUntraced(function* ownerBurstsIn({
  from,
  before,
}: ReportPeriod) {
  const { database } = yield* AgentStorage;
  const turnEventIds = yield* turnEventIdsOfLaterMessages();
  const { sentMessageIds, connectedEventIds } = yield* billyStartedMessages();
  const messages = yield* database
    .select({
      eventId: inboxEvents.eventId,
      receivedAt: inboxEvents.receivedAt,
      repliedTo: inboxEvents.repliedToChannelMessageId,
    })
    .from(inboxEvents)
    .where(
      and(
        eq(inboxEvents.kind, "OwnerMessage"),
        gte(inboxEvents.receivedAt, DateTime.formatIso(from)),
        lt(inboxEvents.receivedAt, DateTime.formatIso(before))
      )
    )
    .orderBy(asc(inboxEvents.sequence));
  const receivedAtOfBurst = new Map<string, string>();
  const answers = new Set<string>();
  for (const { eventId, receivedAt, repliedTo } of messages) {
    const turnEventId = turnEventIds.get(eventId) ?? eventId;
    if (
      connectedEventIds.has(eventId) ||
      (repliedTo !== null && sentMessageIds.has(repliedTo))
    ) {
      answers.add(turnEventId);
    }
    if (turnEventId === eventId) {
      receivedAtOfBurst.set(eventId, receivedAt);
    }
  }
  return [...receivedAtOfBurst].map(
    ([turnEventId, receivedAt]): OwnerBurst => ({
      receivedAt,
      isAnswer: answers.has(turnEventId),
    })
  );
});

const firstOwnerMessageAt = Effect.fnUntraced(function* firstOwnerMessageAt() {
  const { database } = yield* AgentStorage;
  const [row] = yield* database
    .select({ first: min(inboxEvents.receivedAt) })
    .from(inboxEvents)
    .where(eq(inboxEvents.kind, "OwnerMessage"));
  return row?.first ?? null;
});

const requestsOf = (weeks: readonly RequestWeek[]) =>
  weeks.reduce((total, { requests }) => total + requests, 0);

const percentOfDrop = (before: number, after: number) =>
  Math.round((1 - after / before) * 1000) / 10;

const comparisonOf = (
  weeks: readonly RequestWeek[],
  isBaselineComplete: boolean
): RequestComparison => {
  const requestsPerWeekBefore =
    requestsOf(weeks.filter(({ week }) => week < 0)) / weeksBeforeRelease;
  const endedWeeks = weeks.filter(({ week, ended }) => week > 0 && ended);
  const requestsPerWeekAfter =
    endedWeeks.length === 0 ? null : requestsOf(endedWeeks) / endedWeeks.length;
  if (!isBaselineComplete || requestsPerWeekBefore === 0) {
    return {
      requestsPerWeekBefore,
      requestsPerWeekAfter,
      dropPercent: null,
      result: "baseline_incomplete",
    };
  }
  if (requestsPerWeekAfter === null || endedWeeks.length < weeksAfterRelease) {
    return {
      requestsPerWeekBefore,
      requestsPerWeekAfter,
      dropPercent: null,
      result: "too_early",
    };
  }
  const highestRequestsThatMeet =
    requestsPerWeekBefore * (1 - targetDropPercent / 100);
  return {
    requestsPerWeekBefore,
    requestsPerWeekAfter,
    dropPercent: percentOfDrop(requestsPerWeekBefore, requestsPerWeekAfter),
    result: requestsPerWeekAfter <= highestRequestsThatMeet ? "met" : "not_met",
  };
};

export const ownerRequestsOf = Effect.fnUntraced(function* ownerRequestsOf(
  release: DateTime.Utc
) {
  const now = yield* DateTime.now;
  const baseline = baselinePeriodOf(release);
  const bursts = yield* ownerBurstsIn({
    from: baseline.from,
    before: measuredPeriodOf(release).before,
  });
  const weeks = reportWeeksOf(release).map(
    ({ week, from, before }): RequestWeek => {
      const fromText = DateTime.formatIso(from);
      const beforeText = DateTime.formatIso(before);
      const inWeek = bursts.filter(
        ({ receivedAt }) => receivedAt >= fromText && receivedAt < beforeText
      );
      const answers = inWeek.filter(({ isAnswer }) => isAnswer).length;
      return {
        week,
        from: fromText,
        to: beforeText,
        ended: !DateTime.isLessThan(now, before),
        requests: inWeek.length - answers,
        answers,
      };
    }
  );
  const firstMessageAt = yield* firstOwnerMessageAt();
  const isBaselineComplete =
    firstMessageAt !== null &&
    firstMessageAt <= DateTime.formatIso(baseline.from);
  return {
    firstOwnerMessageAt: firstMessageAt,
    weeks,
    comparison: comparisonOf(weeks, isBaselineComplete),
    isBaselineComplete,
  };
});
