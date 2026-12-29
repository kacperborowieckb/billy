import type {
  LivePicture,
  LiveView,
  StopLiveViewAnswer,
  WatchLiveViewRequest,
} from "@repo/contracts/live-view";
import { longestWatchWaitMillis } from "@repo/contracts/live-view";
import { Effect, Option } from "effect";

import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { isBeyondStop } from "../background-job/job-forms.ts";
import { jobWithoutScreenText } from "../background-job/job-without-screen.ts";
import { base64OfBytes } from "../base64.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import type { OpenBrowserOfJob } from "../browser-task/browser-task-queue.ts";
import type { WatchedPicture } from "../browser/browser-engine.ts";
import { stopJobWithNote } from "../personal-agent/job-press.ts";
import { endedWorkTextOf, liveLineOf, stopTexts } from "./live-view-texts.ts";

const jobOfOwner = Effect.fnUntraced(function* jobOfOwner(jobId: string) {
  const job = yield* (yield* BackgroundJobs).byId(jobId);
  return Option.filter(job, ({ status }) => status !== "forgotten");
});

const hasSendStarted = (jobId: string) =>
  BackgroundJobs.use(({ forms }) => forms.ofJob(jobId)).pipe(
    Effect.map((forms) => forms.some(isBeyondStop))
  );

const shownPictureOf = ({
  pictureId,
  takenAtMillis,
  jpeg,
}: WatchedPicture): LivePicture => ({
  pictureId,
  takenAtMillis,
  ...(jpeg === undefined ? {} : { jpegBase64: base64OfBytes(jpeg) }),
});

export const pictureInView = Effect.fnUntraced(function* pictureInView(
  { page, doing }: Pick<OpenBrowserOfJob, "doing" | "page">,
  seenPictureId: string | undefined
) {
  const picture = yield* page.session
    .nextPicture({ seenPictureId, waitMillis: longestWatchWaitMillis })
    .pipe(Effect.orElseSucceed(() => null));
  return {
    line: liveLineOf(picture?.url, doing()),
    ...(picture === null ? {} : { picture: shownPictureOf(picture) }),
  };
});

export const watchJob = Effect.fnUntraced(function* watchJob({
  jobId,
  seenPictureId,
}: WatchLiveViewRequest): Effect.fn.Return<
  Option.Option<LiveView>,
  unknown,
  BackgroundJobs | BrowserTaskQueue
> {
  const job = yield* jobOfOwner(jobId);
  if (Option.isNone(job)) {
    return Option.none();
  }
  const browser = Option.filter(
    yield* (yield* BrowserTaskQueue).liveBrowser,
    (open) => open.jobId === jobId
  );
  if (Option.isSome(browser)) {
    const shown = yield* pictureInView(browser.value, seenPictureId);
    return Option.some({
      _tag: "Live",
      ...shown,
      hasSendStarted: yield* hasSendStarted(jobId),
    });
  }
  return Option.some(
    job.value.status === "running"
      ? {
          _tag: "NoBrowser",
          text: jobWithoutScreenText(job.value),
          hasSendStarted: yield* hasSendStarted(jobId),
        }
      : { _tag: "Ended", text: endedWorkTextOf(job.value) }
  );
});

export const stopWatchedJob = Effect.fnUntraced(function* stopWatchedJob(
  jobId: string,
  behavior: BehaviorConfig
) {
  if (Option.isNone(yield* jobOfOwner(jobId))) {
    return Option.none<StopLiveViewAnswer>();
  }
  const stop = yield* stopJobWithNote(behavior, crypto.randomUUID(), jobId);
  return Option.some<StopLiveViewAnswer>({ text: stopTexts[stop] });
});
