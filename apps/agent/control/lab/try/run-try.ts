import { Effect, Schema } from "effect";

import { runSideOnce } from "../../../src/lab/try-run.ts";
import {
  readyMessage,
  stopMessage,
  TryWorkSchema,
} from "../../../src/lab/try-work.ts";
import type { TryWork } from "../../../src/lab/try-work.ts";

declare const process: {
  readonly on: (
    event: "message" | "disconnect",
    listener: (message: unknown) => void
  ) => void;
  readonly send: (message: unknown) => void;
  readonly disconnect: () => void;
};

const runsAtOneTime = 2;

let isStopped = false;

const runWork = ({ gateway, moments, runs }: TryWork) =>
  Effect.forEach(
    runs,
    (position) =>
      Effect.suspend(() => {
        const side = moments[position.momentIndex]?.[position.side];
        return isStopped || side === undefined
          ? Effect.void
          : runSideOnce(side, gateway, () => isStopped).pipe(
              Effect.map((answer) => process.send({ ...position, ...answer }))
            );
      }),
    { concurrency: runsAtOneTime, discard: true }
  );

process.on("disconnect", () => {
  isStopped = true;
});

process.on("message", async (message) => {
  if (message === stopMessage) {
    isStopped = true;
    return;
  }
  await Effect.runPromise(
    runWork(Schema.decodeUnknownSync(TryWorkSchema)(message))
  );
  process.disconnect();
});

process.send(readyMessage);
