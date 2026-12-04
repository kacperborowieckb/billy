import { and, eq, max, min } from "drizzle-orm";
import { Array as Arr, DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import type { AgentStorage } from "./agent-storage.ts";
import { inboxEvents } from "./storage-schema.ts";

export interface BurstWait {
  readonly quietMillis: number;
  readonly maxWaitMillis: number;
}

export const burstWaitOf = (behavior: BehaviorConfig): BurstWait => ({
  quietMillis: behavior.burstQuietMillis,
  maxWaitMillis: behavior.burstMaxWaitMillis,
});

const burstRecheckMillis = 60_000;

interface PendingSpan {
  readonly first: DateTime.Utc;
  readonly newest: DateTime.Utc;
}

interface ChannelSpan extends PendingSpan {
  readonly channel: ChannelName;
}

const answerAtOf = ({ first, newest }: PendingSpan, wait: BurstWait) =>
  DateTime.min(
    DateTime.add(newest, { milliseconds: wait.quietMillis }),
    DateTime.add(first, { milliseconds: wait.maxWaitMillis })
  );

const earliestOf = (instants: readonly DateTime.Utc[]) =>
  Arr.isReadonlyArrayNonEmpty(instants)
    ? Option.some(Arr.min(instants, DateTime.Order))
    : Option.none<DateTime.Utc>();

export const makeBurstWaitQueries = (
  database: AgentStorage["Service"]["database"]
) => {
  const pendingSpans = database
    .select({
      channel: inboxEvents.channel,
      first: min(inboxEvents.receivedAt),
      newest: max(inboxEvents.receivedAt),
    })
    .from(inboxEvents)
    .where(
      and(
        eq(inboxEvents.state, "pending"),
        eq(inboxEvents.kind, "OwnerMessage")
      )
    )
    .groupBy(inboxEvents.channel)
    .pipe(
      Effect.map((rows) =>
        rows.flatMap(({ channel, first, newest }): ChannelSpan[] =>
          channel === null || first === null || newest === null
            ? []
            : [
                {
                  channel,
                  first: DateTime.makeUnsafe(first),
                  newest: DateTime.makeUnsafe(newest),
                },
              ]
        )
      )
    );

  const dueBurstChannels = (wait: BurstWait) =>
    Effect.all([pendingSpans, DateTime.now]).pipe(
      Effect.map(([spans, now]) =>
        spans
          .filter((span) =>
            DateTime.isLessThanOrEqualTo(answerAtOf(span, wait), now)
          )
          .map(({ channel }) => channel)
      )
    );

  const burstIsDue = (wait: BurstWait) =>
    dueBurstChannels(wait).pipe(Effect.map((channels) => channels.length > 0));

  const burstGrewSince = (instant: DateTime.Utc) =>
    pendingSpans.pipe(
      Effect.map((spans) =>
        spans.some(({ newest }) => DateTime.isGreaterThan(newest, instant))
      )
    );

  const burstAlarmAt = (wait: BurstWait) =>
    Effect.all([pendingSpans, DateTime.now]).pipe(
      Effect.map(([spans, now]) =>
        earliestOf(spans.map((span) => answerAtOf(span, wait))).pipe(
          Option.map((at) =>
            DateTime.isGreaterThan(at, now)
              ? at
              : DateTime.add(now, { milliseconds: burstRecheckMillis })
          )
        )
      )
    );

  return { dueBurstChannels, burstIsDue, burstGrewSince, burstAlarmAt };
};
