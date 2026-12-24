import { Effect, Option } from "effect";

import { Outbox } from "../approval/outbox.ts";
import type { OutboxSend } from "../approval/outbox.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import {
  ownWorkButtonLabels,
  queuedSendOfferIdOf,
} from "../channels/undo-offer.ts";
import type { OwnerMessage } from "../event.ts";
import { isOwnWorkPaused } from "../own-work/own-work-state.ts";
import type { OwnWorkMode } from "../own-work/own-work-state.ts";
import {
  ownWorkLineOf,
  pauseCommand,
  resumeCommand,
} from "../own-work/own-work-text.ts";
import { starterOfEvent } from "../own-work/run-starter-of-event.ts";
import { factsOfJob } from "../run-tools/facts-of-run.ts";
import { Schedules } from "../schedule/schedules.ts";
import { Triggers } from "../trigger/triggers.ts";
import { inChannel } from "./channel-of-event.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";
import { send } from "./delivery.ts";
import { Inbox } from "./inbox.ts";
import { showSettled } from "./settled-offers.ts";
import { tellUnshownSend } from "./unshown-send.ts";

export const ownWorkPressNotices = {
  paused: "Paused",
  on: "Resumed",
} as const satisfies Record<OwnWorkMode, string>;

const codeRow = (content: string): ConversationRow => ({
  kind: "receipt",
  message: { role: "assistant", content },
  trustLevel: "owner",
  sourceConnections: [],
});

const commandOf = {
  paused: pauseCommand,
  on: resumeCommand,
} as const satisfies Record<OwnWorkMode, string>;

const changedSentenceOf = {
  paused: "Code paused your own work.",
  on: "Your own work goes on.",
} as const satisfies Record<OwnWorkMode, string>;

const withdrawnRowOf = ({ tool, catalogId, target }: OutboxSend) =>
  codeRow(
    `(The Owner paused your own work. Code did not send ${tool} (${catalogId}) to ${target}.)`
  );

const withdrawSend = Effect.fnUntraced(function* withdrawSend(sendId: number) {
  const outbox = yield* Outbox;
  if (!(yield* outbox.cancel(sendId, null))) {
    return;
  }
  const withdrawn = yield* outbox.find(sendId);
  if (Option.isSome(withdrawn)) {
    const { eventId } = withdrawn.value;
    yield* (yield* Conversation).append({
      eventId,
      recordedAs: `${eventId}:outbox:${sendId}`,
      rows: [withdrawnRowOf(withdrawn.value)],
    });
    yield* tellUnshownSend(withdrawn.value, "failed");
  }
  yield* showSettled(queuedSendOfferIdOf(sendId));
});

const withdrawHeldSends = Effect.gen(function* withdrawHeldSendsEffect() {
  for (const { sendId, eventId } of yield* (yield* Outbox).waitingSends) {
    if ((yield* starterOfEvent(eventId)) === "billy") {
      yield* withdrawSend(sendId);
    }
  }
});

export const withdrawHeldSendsWhenPaused = isOwnWorkPaused.pipe(
  Effect.flatMap((paused) => (paused ? withdrawHeldSends : Effect.void))
);

const wakeHeldJobs = Effect.gen(function* wakeHeldJobsEffect() {
  const jobs = yield* BackgroundJobs;
  for (const { jobId, origin } of yield* jobs.running) {
    if (factsOfJob[origin].startedBy === "billy") {
      yield* jobs
        .wake(jobId)
        .pipe(
          Effect.catchTag("JobWorkflowFailed", ({ cause }) =>
            Effect.logWarning(
              "A held job was not woken; it looks again within an hour",
              { jobId, cause }
            )
          )
        );
    }
  }
});

const goOnAfterResume = Triggers.pipe(
  Effect.flatMap((triggers) => triggers.lookAgain),
  Effect.andThen(wakeHeldJobs)
);

export const followOwnWorkChange = Effect.gen(
  function* followOwnWorkChangeEffect() {
    yield* (yield* isOwnWorkPaused) ? withdrawHeldSends : goOnAfterResume;
    yield* (yield* Schedules).rearmWithoutFailing;
  }
).pipe(
  Effect.catchCause((cause) =>
    Effect.logError("A change of the own work was not followed", cause)
  )
);

export const confirmOwnWorkCommand = Effect.fnUntraced(
  function* confirmOwnWorkCommand(message: OwnerMessage, mode: OwnWorkMode) {
    const stored = yield* (yield* Inbox).storedOwnerMessage(message);
    if (Option.isNone(stored)) {
      return;
    }
    const { eventId } = stored.value;
    yield* (yield* Conversation).append({
      eventId,
      recordedAs: `${eventId}:own-work`,
      rows: [
        codeRow(
          `(The Owner sent ${commandOf[mode]}. ${changedSentenceOf[mode]})`
        ),
      ],
    });
    yield* send(stored.value, ownWorkLineOf(mode)).pipe(
      inChannel(message.channel)
    );
  },
  Effect.catchCause((cause) =>
    Effect.logError("A pause or resume command was not confirmed", cause)
  )
);

export const pressOwnWork = Effect.fnUntraced(function* pressOwnWork(
  eventId: string,
  mode: OwnWorkMode
) {
  yield* (yield* Conversation).append({
    eventId,
    recordedAs: `${eventId}:own-work`,
    rows: [
      codeRow(
        `(The Owner tapped ${ownWorkButtonLabels[mode]}. ${changedSentenceOf[mode]})`
      ),
    ],
  });
  return ownWorkPressNotices[mode];
});
