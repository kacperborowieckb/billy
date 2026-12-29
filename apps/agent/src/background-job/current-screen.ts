import { Effect, Option } from "effect";

import { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import type { OpenBrowserOfJob } from "../browser-task/browser-task-queue.ts";
import { Channel } from "../channels/channel.ts";
import { Files } from "../file/files.ts";
import type { StoredFile } from "../file/files.ts";
import { isWebAddress, pageHostOf } from "../page-read/page-url.ts";
import { destinationOf } from "../personal-agent/delivery-send.ts";
import type { InboxEvent } from "../personal-agent/inbox.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { jobWithoutScreenText } from "./job-without-screen.ts";
import { sendJobPictures } from "./send-job-pictures.ts";

export interface CurrentScreenServices {
  readonly browserTaskQueue: BrowserTaskQueue["Service"];
  readonly backgroundJobs: Pick<BackgroundJobs["Service"], "pictures">;
}

const pictureOf = (browser: OpenBrowserOfJob) => {
  const doing = browser.doing();
  return browser.page.session.picture.pipe(
    Effect.map((picture) => ({ ...picture, doing, jobId: browser.jobId })),
    Effect.tapError(({ message }) =>
      Effect.logWarning("The current screen was not taken", { reason: message })
    ),
    Effect.option,
    Effect.map(Option.filter(({ url }) => isWebAddress(url)))
  );
};

export const keepCurrentScreen = Effect.fnUntraced(function* keepCurrentScreen(
  { browserTaskQueue, backgroundJobs }: CurrentScreenServices,
  sourceEventId: string,
  isMeant: (browser: OpenBrowserOfJob) => boolean = () => true
) {
  const browser = Option.filter(yield* browserTaskQueue.openBrowser, isMeant);
  if (Option.isNone(browser)) {
    return Option.none<StoredFile>();
  }
  const taken = yield* pictureOf(browser.value);
  if (Option.isNone(taken)) {
    return Option.none<StoredFile>();
  }
  const { url, screenshot, doing, jobId } = taken.value;
  const host = pageHostOf(url);
  return yield* backgroundJobs.pictures.keepFile({
    jobId,
    sourceEventId,
    name: `Screen of ${host}`,
    caption: `I am on ${host} and I am ${doing}.\n${url}`,
    bytes: screenshot,
  });
});

export const keepScreenOfJob = Effect.fnUntraced(function* keepScreenOfJob(
  eventId: string,
  jobId: string
) {
  return yield* keepCurrentScreen(
    {
      browserTaskQueue: yield* BrowserTaskQueue,
      backgroundJobs: yield* BackgroundJobs,
    },
    `${eventId}:screen:${crypto.randomUUID()}`,
    (browser) => browser.jobId === jobId
  );
});

export const screenSourceOfTurn = (eventId: string) => `${eventId}:screen`;

export const sendScreen = Effect.fnUntraced(function* sendScreen(
  conversationId: string,
  { fileId, extract, name }: StoredFile
) {
  return yield* sendJobPictures({ channel: yield* Channel, conversationId }, [
    { fileId, caption: extract ?? name },
  ]);
});

const sayNoPageIsOpen = Effect.fnUntraced(function* sayNoPageIsOpen(
  conversationId: string,
  jobId: string
) {
  const job = yield* (yield* BackgroundJobs).byId(jobId);
  if (Option.isSome(job)) {
    yield* (yield* Channel).send({
      conversationId,
      text: jobWithoutScreenText(job.value),
    });
  }
});

const sendNewScreen = Effect.fnUntraced(function* sendNewScreen(
  eventId: string,
  jobId: string,
  conversationId: string
) {
  const screen = yield* keepScreenOfJob(eventId, jobId);
  yield* Option.match(screen, {
    onNone: () => sayNoPageIsOpen(conversationId, jobId),
    onSome: (file) => sendScreen(conversationId, file),
  });
});

export const sendScreenOfTurn = Effect.fnUntraced(function* sendScreenOfTurn(
  event: InboxEvent,
  replyTo: InboxEvent,
  delivery: "Confirmed" | "Failed" | "Unconfirmed"
) {
  const files = yield* Files;
  const asked = yield* files.ofSourceEvent(screenSourceOfTurn(event.eventId));
  if (asked === undefined) {
    return;
  }
  const { jobId } = asked;
  const destination = yield* destinationOf(replyTo);
  if (delivery === "Confirmed" && jobId !== null && destination !== undefined) {
    yield* sendNewScreen(event.eventId, jobId, destination.conversationId);
  }
  yield* files.deleteJobPicture(asked.fileId);
});
