import { Effect } from "effect";

import { keepBackgroundJobGoing } from "../background-job/job-limits.ts";
import type { KeepGoing } from "../background-job/job-limits.ts";
import { giveFreePlaces } from "../background-job/job-place-wait.ts";
import { stopBackgroundJob } from "../background-job/job-stop.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";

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
