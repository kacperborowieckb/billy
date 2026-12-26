import { DateTime, Effect } from "effect";

import type { SelfStartedBudgetBehavior } from "../personal-agent/self-started-budget.ts";
import { goalMessagesIn, helpInBriefsIn } from "./goal-messages.ts";
import type { GoalsReport } from "./goals-report-schema.ts";
import { messagesADayOf } from "./messages-a-day.ts";
import { ownerRequestsOf } from "./owner-requests.ts";
import { measuredPeriodOf } from "./report-period.ts";
import { selfStartedCostIn } from "./self-started-cost.ts";
import { selfStartedHelpIn } from "./self-started-help.ts";
import { waitingResultsSince } from "./waiting-results.ts";

export const goalsReportOf = Effect.fnUntraced(function* goalsReportOf(
  releaseTime: string,
  behavior: SelfStartedBudgetBehavior
) {
  const release = DateTime.makeUnsafe(releaseTime);
  const measured = measuredPeriodOf(release);
  const { isBaselineComplete, ...requests } = yield* ownerRequestsOf(release);
  return {
    release: DateTime.formatIso(release),
    readAt: DateTime.formatIso(yield* DateTime.now),
    ...requests,
    goalMessages: yield* goalMessagesIn(measured),
    helpInBriefs: yield* helpInBriefsIn(measured),
    waitingResults: yield* waitingResultsSince(release),
    selfStartedHelp: yield* selfStartedHelpIn(measured),
    messagesADay: yield* messagesADayOf(release, { isBaselineComplete }),
    cost: yield* selfStartedCostIn(measured, behavior),
  } satisfies GoalsReport;
});
