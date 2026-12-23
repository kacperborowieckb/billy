import { and, asc, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { isOwnWorkPausedIn } from "../own-work/own-work-state.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import { earliestOf } from "../schedule/outcome-alarm-queries.ts";
import {
  triggerFires,
  triggerNotices,
  triggers,
  triggerVersions,
} from "./trigger-schema.ts";

type Database = AgentStorage["Service"]["database"];

const unsentRetryMillis = 60_000;

export const triggerAlarmAt = Effect.fnUntraced(function* triggerAlarmAt(
  database: Database
) {
  if (yield* isOwnWorkPausedIn(database)) {
    return Option.none<DateTime.Utc>();
  }
  const now = yield* DateTime.now;
  const woken = yield* database
    .select({ triggerId: triggers.triggerId })
    .from(triggers)
    .innerJoin(
      triggerVersions,
      and(
        eq(triggerVersions.triggerId, triggers.triggerId),
        eq(triggerVersions.version, triggers.version)
      )
    )
    .where(
      and(
        eq(triggers.state, "active"),
        isNull(triggerVersions.read),
        gt(triggers.wakeSequence, triggers.checkedSequence),
        gt(triggerVersions.endsAt, DateTime.formatIso(now))
      )
    )
    .limit(1);
  const [nextPoll] = yield* database
    .select({ nextPollAt: triggers.nextPollAt })
    .from(triggers)
    .innerJoin(
      triggerVersions,
      and(
        eq(triggerVersions.triggerId, triggers.triggerId),
        eq(triggerVersions.version, triggers.version)
      )
    )
    .where(
      and(
        eq(triggers.state, "active"),
        isNotNull(triggers.nextPollAt),
        gt(triggerVersions.endsAt, DateTime.formatIso(now))
      )
    )
    .orderBy(asc(triggers.nextPollAt))
    .limit(1);
  const unsent = yield* database
    .select({ heldUntil: triggerFires.heldUntil })
    .from(inboxEvents)
    .innerJoin(triggerFires, eq(triggerFires.fireId, inboxEvents.fireId))
    .where(eq(inboxEvents.state, "pending"));
  const ends = yield* database
    .select({ endsAt: triggerVersions.endsAt })
    .from(triggers)
    .innerJoin(
      triggerVersions,
      and(
        eq(triggerVersions.triggerId, triggers.triggerId),
        eq(triggerVersions.version, triggers.version)
      )
    )
    .where(inArray(triggers.state, ["active", "paused"]));
  const notices = yield* database
    .select({ sendAt: triggerNotices.sendAt })
    .from(triggerNotices)
    .where(eq(triggerNotices.state, "waiting"));
  const retryAt = DateTime.add(now, { milliseconds: unsentRetryMillis });
  return earliestOf([
    woken.length === 0 ? Option.none() : Option.some(now),
    Option.fromNullishOr(nextPoll?.nextPollAt).pipe(
      Option.flatMap((due) => DateTime.make(due)),
      Option.map((due) => DateTime.max(due, now))
    ),
    ...ends.map(({ endsAt }) => DateTime.make(endsAt)),
    ...notices.map(({ sendAt }) => DateTime.make(sendAt)),
    ...unsent.map(({ heldUntil }) =>
      Option.fromNullishOr(heldUntil).pipe(
        Option.flatMap((held) => DateTime.make(held)),
        Option.filter((held) => DateTime.isGreaterThan(held, now)),
        Option.orElse(() => Option.some(retryAt))
      )
    ),
  ]);
});
