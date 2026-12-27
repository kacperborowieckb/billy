import { Effect } from "effect";

import { PendingApprovals } from "../approval/pending-approvals.ts";
import {
  formNumbersOf,
  isFormCard,
  isOpenFormCard,
} from "../form-send/form-approvals.ts";
import { offerFormToolName } from "../form-send/form-tool-names.ts";
import { BackgroundJobs } from "./background-jobs.ts";

interface StepsOfJob {
  readonly jobId: string;
  readonly turnEventIds: readonly string[];
}

export const withdrawFormCardsOf = Effect.fnUntraced(
  function* withdrawFormCardsOf(
    eventId: string,
    { jobId, turnEventIds }: StepsOfJob
  ) {
    const pendingApprovals = yield* PendingApprovals;
    const jobs = yield* BackgroundJobs;
    const approvals = (yield* Effect.forEach(
      turnEventIds,
      pendingApprovals.forTurn
    )).flat();
    const open = approvals.filter(isOpenFormCard);
    if (open.length === 0) {
      return [];
    }
    const eventIds = [...new Set(open.map(({ turnEventId }) => turnEventId))];
    const withdrawn = yield* pendingApprovals.withdrawOpenOfTurns(
      eventId,
      eventIds,
      [offerFormToolName]
    );
    yield* jobs.forms.withdraw(jobId, open.flatMap(formNumbersOf));
    const withOtherDrafts = approvals
      .filter((other) => other.state === "draft" && !isFormCard(other))
      .map(({ turnEventId }) => turnEventId);
    yield* jobs.takeBackCardMessages(
      jobId,
      eventIds.filter((id) => !withOtherDrafts.includes(id))
    );
    return withdrawn;
  }
);
