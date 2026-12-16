import { and, count, gte, lt } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { proactiveMessages } from "../proactive/proactive-schema.ts";
import type { MessagesADay } from "./goals-report-schema.ts";
import {
  baselinePeriodOf,
  daysIn,
  measuredPeriodOf,
  periodUntil,
} from "./report-period.ts";
import type { ReportPeriod } from "./report-period.ts";

const sentIn = Effect.fnUntraced(function* sentIn({
  from,
  before,
}: ReportPeriod) {
  const { database } = yield* AgentStorage;
  const [row] = yield* database
    .select({ sent: count() })
    .from(proactiveMessages)
    .where(
      and(
        gte(proactiveMessages.sentAt, DateTime.formatIso(from)),
        lt(proactiveMessages.sentAt, DateTime.formatIso(before))
      )
    );
  return row?.sent ?? 0;
});

const roundedToHundredths = (value: number) => Math.round(value * 100) / 100;

export const messagesADayOf = Effect.fnUntraced(function* messagesADayOf(
  release: DateTime.Utc,
  { isBaselineComplete }: { readonly isBaselineComplete: boolean }
) {
  const now = yield* DateTime.now;
  const baseline = baselinePeriodOf(release);
  const measured = measuredPeriodOf(release);
  const daysBefore = daysIn(baseline);
  const daysAfter = daysIn(periodUntil(measured, now));
  const sentBefore = yield* sentIn(baseline);
  const sentAfter = yield* sentIn(measured);
  const resultOf = (): MessagesADay["result"] => {
    if (!isBaselineComplete) {
      return "baseline_incomplete";
    }
    if (DateTime.isLessThan(now, measured.before)) {
      return "too_early";
    }
    return sentAfter * daysBefore <= sentBefore * daysAfter ? "met" : "not_met";
  };
  return {
    sentBefore,
    sentAfter,
    daysAfter,
    perDayBefore: roundedToHundredths(sentBefore / daysBefore),
    perDayAfter:
      daysAfter === 0 ? null : roundedToHundredths(sentAfter / daysAfter),
    result: resultOf(),
  } satisfies MessagesADay;
});
