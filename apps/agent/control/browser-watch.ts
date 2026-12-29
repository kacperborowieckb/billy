import { randomUUID } from "node:crypto";

import { Console, Effect, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import {
  LiveTrialAnswerSchema,
  liveTrialRoute,
} from "../browser-trial/live-view/live-trial-contract.ts";
import type { LiveTrialAnswer } from "../browser-trial/live-view/live-trial-contract.ts";
import { deployedWorker, keyVariable } from "./deployed-trial.ts";
import type { TrialWorker } from "./deployed-trial.ts";
import { watchLiveView, watchSummaryOf } from "./live-view-watch.ts";
import type { WatchRecord } from "./live-view-watch.ts";

interface LiveTrial {
  readonly worker: TrialWorker;
  readonly watchers: number;
  readonly picturesTo: string | undefined;
}

const firstPictureAfter = (
  { pictures }: WatchRecord,
  startedAtMillis: number
) => {
  const next = pictures.find(
    ({ takenAtMillis }) => takenAtMillis >= startedAtMillis
  );
  return next === undefined
    ? "none"
    : `${next.arrivedAtMillis - startedAtMillis} ms`;
};

const renderTrial = (
  { engine, openedAfterMillis, steps }: LiveTrialAnswer,
  records: readonly WatchRecord[]
) => [
  `Engine: ${engine}; browser open after ${openedAfterMillis} ms`,
  ...steps.map(
    ({ doing, startedAtMillis, endedAtMillis, title, elements, textDigest }) =>
      [
        `  ${endedAtMillis - startedAtMillis} ms ${doing}: ${title}, ${elements} elements, text ${textDigest}`,
        ...records.map(
          (record) =>
            `first picture after the step began: ${firstPictureAfter(record, startedAtMillis)}`
        ),
      ].join("; ")
  ),
  `Time of all steps: ${steps.reduce((sum, { startedAtMillis, endedAtMillis }) => sum + endedAtMillis - startedAtMillis, 0)} ms`,
  ...records.flatMap(watchSummaryOf),
];

const runTrial = async ({ worker, watchers, picturesTo }: LiveTrial) => {
  const { workerUrl, token } = worker;
  const authorization = `Bearer ${token}`;
  const jobId = randomUUID();
  let isOver = false;
  const run = fetch(new URL(liveTrialRoute, workerUrl), {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify({ jobId, origin: new URL(workerUrl).origin }),
  }).finally(() => {
    isOver = true;
  });
  const [response, ...records] = await Promise.all([
    run,
    ...Array.from({ length: watchers }, (_, index) =>
      watchLiveView({
        workerUrl,
        authorization,
        jobId,
        isOver: () => isOver,
        picturesTo: index === 0 ? picturesTo : undefined,
      })
    ),
  ]);
  if (!response.ok) {
    throw new Error(`${response.status} ${await response.text()}`);
  }
  const answer = Schema.decodeUnknownSync(LiveTrialAnswerSchema)(
    await response.json()
  );
  return renderTrial(answer, records);
};

const printLiveTrial = (trial: LiveTrial) =>
  Effect.promise(() => runTrial(trial)).pipe(
    Effect.flatMap((lines) => Console.log(lines.join("\n")))
  );

const mostWatchers = 3;

export const watch = Command.make(
  "watch",
  {
    url: Flag.String("url").pipe(
      Flag.withDescription("The URL of the deployed browser trial Worker")
    ),
    watchers: Flag.Int("watchers").pipe(
      Flag.withDescription(
        `How many live views watch the task, from 0 to ${mostWatchers}`
      ),
      Flag.withSchema(
        Schema.Int.pipe(
          Schema.check(Schema.isBetween({ minimum: 0, maximum: mostWatchers }))
        )
      ),
      Flag.withDefault(1)
    ),
    pictures: Flag.String("pictures").pipe(
      Flag.withDescription(
        "The directory for each picture that the first view gets"
      ),
      Flag.optional
    ),
  },
  ({ url: workerUrl, watchers, pictures }) =>
    Effect.gen(function* watchCommand() {
      yield* printLiveTrial({
        worker: yield* deployedWorker(workerUrl),
        watchers,
        picturesTo: Option.getOrUndefined(pictures),
      });
    })
).pipe(
  Command.withDescription(
    `Run one browser task with no model on the deployed browser trial Worker, with live views that watch it or with none. It prints the time and the result of each step, the time to the first picture, the number of pictures, their delay, and the data. It costs machine time. ${keyVariable} holds the TRIAL_KEY of the Worker.`
  )
);
