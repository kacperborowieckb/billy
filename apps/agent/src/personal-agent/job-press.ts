import { Effect, Option } from "effect";

import { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { BackgroundJob } from "../background-job/background-jobs.ts";
import {
  keepScreenOfJob,
  sendScreen,
} from "../background-job/current-screen.ts";
import { quotedGoalOf } from "../background-job/job-goal-quote.ts";
import { keepBackgroundJobGoing } from "../background-job/job-limits.ts";
import type { KeepGoing } from "../background-job/job-limits.ts";
import { giveFreePlaces } from "../background-job/job-place-wait.ts";
import { stopBackgroundJob } from "../background-job/job-stop.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { inTranscriptTurn } from "../display-transcript/display-transcript.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";
import { deliveryStateOf, mayHaveReachedOwner, send } from "./delivery.ts";
import type { UndoPressedEvent } from "./inbox.ts";

export const stoppedJobPressNotice = "Stopped";

export const endedJobPressNotice = "This work already ended";

export const keptGoingPressNotice = "Going on";

export const alreadyGoingOnPressNotice = "This work already goes on";

const stoppedJobRow: ConversationRow = {
  kind: "receipt",
  message: {
    role: "assistant",
    content:
      "(The Owner tapped Stop. Code stopped the Background Job: it sends no result, and its open cards are cancelled.)",
  },
  trustLevel: "owner",
  sourceConnections: [],
};

export const pressStopJob = Effect.fnUntraced(function* pressStopJob(
  behavior: BehaviorConfig,
  eventId: string,
  jobId: string
) {
  const stop = yield* stopBackgroundJob(jobId, eventId);
  if (stop === "NotRunning") {
    return endedJobPressNotice;
  }
  yield* giveFreePlaces(behavior);
  yield* (yield* Conversation).append({
    eventId,
    recordedAs: `${eventId}:stop`,
    rows: [stoppedJobRow],
  });
  return stoppedJobPressNotice;
});

const keptGoingRow: ConversationRow = {
  kind: "receipt",
  message: {
    role: "assistant",
    content:
      "(The Owner tapped Keep going. The Background Job goes on with one more allowance of the same size.)",
  },
  trustLevel: "owner",
  sourceConnections: [],
};

const noticeOfKeepGoing: Readonly<Record<KeepGoing, string>> = {
  KeptGoing: keptGoingPressNotice,
  NotAsked: alreadyGoingOnPressNotice,
  NotRunning: endedJobPressNotice,
};

export const pressKeepGoing = Effect.fnUntraced(function* pressKeepGoing(
  behavior: BehaviorConfig,
  eventId: string,
  jobId: string
) {
  const kept = yield* keepBackgroundJobGoing(jobId, behavior);
  if (kept === "KeptGoing") {
    yield* (yield* Conversation).append({
      eventId,
      recordedAs: `${eventId}:keep-going`,
      rows: [keptGoingRow],
    });
  }
  return noticeOfKeepGoing[kept];
});

export const shownScreenPressNotice = "Here it is";

export const noScreenPressNotice = "No page is open now";

export const screenNotSentPressNotice =
  "I could not send it. Tap again to retry.";

export const jobWithoutScreenText = (
  job: Pick<BackgroundJob, "startContext" | "stepsDone">
) => {
  const goal = quotedGoalOf(job);
  return [
    "I have no page open in a browser now, so there is no screen to show.",
    goal === "" ? "The work still runs." : `I still work on this: "${goal}".`,
    `Steps done: ${job.stepsDone}.`,
  ].join(" ");
};

const shownJobRowOf = (content: string): ConversationRow => ({
  kind: "receipt",
  message: { role: "assistant", content },
  trustLevel: "owner",
  sourceConnections: [],
});

const recordShown = (eventId: string, content: string) =>
  Conversation.use((conversation) =>
    conversation.append({
      eventId,
      recordedAs: `${eventId}:show-job`,
      rows: [shownJobRowOf(content)],
    })
  );

const sayWhatJobDoes = Effect.fnUntraced(function* sayWhatJobDoes(
  event: UndoPressedEvent,
  job: BackgroundJob
) {
  const text = jobWithoutScreenText(job);
  if ((yield* deliveryStateOf(event.eventId))._tag === "Unsent") {
    yield* send(event, text);
  }
  if (!mayHaveReachedOwner(yield* deliveryStateOf(event.eventId))) {
    return screenNotSentPressNotice;
  }
  yield* recordShown(
    event.eventId,
    `(The Owner tapped Show me. No browser was open, so code sent:)\n${text}`
  );
  return noScreenPressNotice;
});

export const pressShowJob = Effect.fnUntraced(function* pressShowJob(
  event: UndoPressedEvent,
  jobId: string
) {
  const { eventId, conversationId } = event;
  const job = Option.filter(
    yield* (yield* BackgroundJobs).byId(jobId),
    ({ status }) => status === "running"
  );
  if (Option.isNone(job)) {
    return endedJobPressNotice;
  }
  const screen = yield* keepScreenOfJob(eventId, jobId);
  if (Option.isNone(screen)) {
    return yield* sayWhatJobDoes(event, job.value);
  }
  const sent = yield* sendScreen(conversationId, screen.value).pipe(
    inTranscriptTurn(eventId)
  );
  if (sent._tag !== "Confirmed") {
    return screenNotSentPressNotice;
  }
  yield* recordShown(
    eventId,
    "(The Owner tapped Show me. Code sent a new picture of the browser with the step of the job.)"
  );
  return shownScreenPressNotice;
});
