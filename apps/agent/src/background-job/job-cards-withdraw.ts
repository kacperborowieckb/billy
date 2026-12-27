import { Effect } from "effect";

import { PendingApprovals } from "../approval/pending-approvals.ts";
import { offerFormToolName } from "../form-send/form-tool-names.ts";
import { startPartToolName } from "../job-part/part-values.ts";
import { editApprovalMessage } from "../personal-agent/approval-message-edit.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { jobTurnEventIdsUpTo } from "./job-turn-event-id.ts";

type EndedJob = Pick<BackgroundJob, "jobId" | "stepsDone">;

export const withdrawOpenCardsOf = (
  eventId: string,
  jobs: readonly EndedJob[]
) =>
  PendingApprovals.pipe(
    Effect.flatMap((pendingApprovals) =>
      pendingApprovals.withdrawOpenOfTurns(
        eventId,
        jobs.flatMap(({ jobId, stepsDone }) =>
          jobTurnEventIdsUpTo(jobId, stepsDone + 1)
        )
      )
    )
  );

export const showWithdrawnCards = (pendingApprovalIds: readonly string[]) =>
  Effect.forEach(
    pendingApprovalIds,
    (pendingApprovalId) => editApprovalMessage(pendingApprovalId),
    { discard: true }
  );

export const withdrawStepCardsOf = (
  eventId: string,
  { jobId, stepsDone }: EndedJob
) =>
  PendingApprovals.pipe(
    Effect.flatMap((pendingApprovals) =>
      pendingApprovals.withdrawOpenOfTurns(
        eventId,
        jobTurnEventIdsUpTo(jobId, stepsDone + 1),
        [startPartToolName, offerFormToolName]
      )
    )
  );

export const withdrawCardsOfRunningJob = (eventId: string, job: EndedJob) =>
  withdrawStepCardsOf(eventId, job).pipe(Effect.flatMap(showWithdrawnCards));
