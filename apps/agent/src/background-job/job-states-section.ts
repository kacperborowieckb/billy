import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { earlierOwnerMessagesOf } from "./earlier-owner-messages.ts";
import type { EndedJob, RunningJob } from "./running-jobs.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";

export const startAgainRule = `When the message of the Owner answers a question of an ended job, corrects it, adds what was missing, or asks again for work that ended with no result, call ${startBackgroundJobToolName} in this Turn: the new job also gets their earlier messages. The message of the ended job is no answer to a new request when it says that the work failed or found nothing. A reply alone starts nothing.`;

export const endedJobMessageRule =
  '"Done" says only that a job ended, not that it found an answer: that is in its message. When its message says that you did not open the browser because of your own safety rule, never say or suggest that the site blocked it.';

export const jobStatesRule =
  "The Background Jobs that the Owner asked for, as code stores them now. Say only this about their state, also when an earlier message of yours says something else:";

export const noJobRunsLine =
  "No job that the Owner asked for runs now, so never say that you still look or work on it.";

type TimeText = (isoTime: string) => string;

const waitTextOf = (
  { waitsForOwner, asksToKeepGoing, openWait }: RunningJob,
  timeText: TimeText
) => {
  if (openWait !== undefined) {
    const until = timeText(openWait.until);
    return openWait.triggerId === undefined
      ? ` It rests until ${until} and then goes on.`
      : ` It rests until a watch finds a match, at the latest ${until}.`;
  }
  if (asksToKeepGoing) {
    return " It stopped at a limit and waits for a tap of the Owner on Keep going.";
  }
  return waitsForOwner ? " It waits for a tap of the Owner on a card." : "";
};

const runningLineOf = (job: RunningJob, timeText: TimeText) =>
  `- ${job.jobId}: runs since ${timeText(job.startedAt)}, steps done: ${job.stepsDone}.${waitTextOf(job, timeText)}`;

const endTextOf = ({ status, messageWaits }: EndedJob) => {
  if (status === "stopped") {
    return "the Owner stopped it, and there is no result";
  }
  const outcome = status === "done" ? "done" : "failed";
  return messageWaits
    ? `${outcome}, and its message to the Owner waits to be sent`
    : `${outcome}, and the Owner got its message`;
};

const endedLineOf = (job: EndedJob, timeText: TimeText) =>
  `- ${job.jobId}: ended ${timeText(job.endedAt)}: ${endTextOf(job)}.`;

const lastEndedInRecentChat = Effect.fnUntraced(function* lastEndedInRecentChat(
  behavior: BehaviorConfig,
  burst: Burst
) {
  const [oldest] = yield* earlierOwnerMessagesOf(yield* Inbox, behavior, burst);
  return oldest === undefined
    ? Option.none<EndedJob>()
    : yield* (yield* BackgroundJobs).lastEndedSince(
        DateTime.makeUnsafe(oldest.sentAt)
      );
});

export const jobStatesSection = Effect.fnUntraced(function* jobStatesSection(
  behavior: BehaviorConfig,
  burst: Burst
) {
  const jobs = yield* (yield* BackgroundJobs).running;
  const running = jobs.filter(({ origin }) => origin === "owner_message");
  const ended = Option.toArray(yield* lastEndedInRecentChat(behavior, burst));
  if (running.length === 0 && ended.length === 0) {
    return [];
  }
  const timeZone = Option.getOrElse(yield* ownerTimeZone(behavior), () =>
    DateTime.zoneMakeNamedUnsafe("UTC")
  );
  const timeText = (isoTime: string) =>
    localTimeOf(DateTime.makeUnsafe(isoTime), timeZone);
  return [
    [
      jobStatesRule,
      ...running.map((job) => runningLineOf(job, timeText)),
      ...ended.map((job) => endedLineOf(job, timeText)),
      ...(running.length === 0 ? [noJobRunsLine] : []),
      ...(ended.length === 0 ? [] : [startAgainRule, endedJobMessageRule]),
    ].join("\n"),
  ];
});
