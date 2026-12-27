import { Effect } from "effect";

import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { jobOfFormCard } from "./form-approvals.ts";

export type RepliedJobs = ReadonlyMap<string, string>;

export type RepliedJobsOf = (
  burst: Burst
) => Effect.Effect<RepliedJobs, unknown>;

export const repliedJobsOf = Effect.fnUntraced(function* repliedJobsOf(
  burst: Burst
) {
  const pendingApprovals = yield* PendingApprovals;
  const replied = new Map<string, string>();
  for (const { eventId, channel, repliedToChannelMessageId } of burst) {
    if (repliedToChannelMessageId !== undefined) {
      const jobId = (yield* pendingApprovals.ofMessage(
        channel,
        repliedToChannelMessageId
      ))
        .map(jobOfFormCard)
        .find((found) => found !== undefined);
      if (jobId !== undefined) {
        replied.set(eventId, jobId);
      }
    }
  }
  return replied satisfies RepliedJobs;
});

export const repliedCardSection = Effect.fnUntraced(
  function* repliedCardSection(burst: Burst) {
    const jobIds = [...new Set((yield* repliedJobsOf(burst)).values())];
    return jobIds.map(
      (jobId) =>
        `The Owner replied to the Form Card of the Background Job ${jobId}, so the words of that reply are about that job.`
    );
  }
);
