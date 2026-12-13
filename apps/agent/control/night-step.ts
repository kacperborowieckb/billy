import { Effect } from "effect";

import { evalWorkerClient } from "./eval/eval-worker-client.ts";
import {
  evalWorkerMain,
  jobsTimeoutMillis,
  turnTimeoutMillis,
} from "./eval/local-eval-agent.ts";

export const nightStep = "night";

const nightText = "The Night Review ran";

export const workerMainWithNight = evalWorkerMain;

interface NightOfOwner {
  readonly workerUrl: URL;
  readonly operatorToken: string;
  readonly ownerId: string;
  readonly conversationId: string;
}

export const letNightCome = Effect.fnUntraced(function* letNightCome({
  workerUrl,
  operatorToken,
  ownerId,
  conversationId,
}: NightOfOwner) {
  const client = evalWorkerClient({
    workerUrl,
    operatorToken,
    turnTimeoutMillis,
    jobsTimeoutMillis,
  });
  const { scheduleId } = yield* client.backgroundRun({
    ownerId,
    conversationId,
    run: "night_review",
  });
  yield* client.runSettled(ownerId, nightText, scheduleId);
  return nightText;
});
