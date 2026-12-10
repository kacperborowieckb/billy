import { and, eq, gt, inArray } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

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
        gt(triggers.wakeSequence, triggers.checkedSequence),
        gt(triggerVersions.endsAt, DateTime.formatIso(now))
      )
    )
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
