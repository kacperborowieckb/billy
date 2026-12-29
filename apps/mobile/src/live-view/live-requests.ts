import {
  stopWaitMillis,
  ViewRefusedError,
  watchWaitMillis,
} from "@repo/billy-page/live-watch";
import type { LiveRequests } from "@repo/billy-page/live-watch";
import type { Pairing } from "@repo/contracts/device-socket";
import {
  StopLiveViewAnswerSchema,
  stopLiveViewPath,
  WatchLiveViewAnswerSchema,
  watchLiveViewPath,
} from "@repo/contracts/live-view";
import { Schema } from "effect";

import { deviceRequest, postJson } from "../pairing/device-request.ts";

const answerOf = async (
  pairing: Pairing,
  path: string,
  { body, waitMillis }: { readonly body: object; readonly waitMillis: number }
): Promise<unknown> => {
  const response = await deviceRequest(pairing, path, {
    ...postJson(body),
    signal: AbortSignal.timeout(waitMillis),
  });
  if (response === null) {
    throw new Error("Billy did not answer");
  }
  if (!response.ok) {
    throw new ViewRefusedError(response.status);
  }
  return await response.json();
};

export const liveRequestsOf = (
  pairing: Pairing,
  jobId: string
): LiveRequests => ({
  watchNext: async (seenPictureId) => {
    const answer = await answerOf(pairing, watchLiveViewPath, {
      body: { jobId, seenPictureId },
      waitMillis: watchWaitMillis,
    });
    return Schema.decodeUnknownSync(WatchLiveViewAnswerSchema)(answer).view;
  },
  stopWork: async () =>
    Schema.decodeUnknownSync(StopLiveViewAnswerSchema)(
      await answerOf(pairing, stopLiveViewPath, {
        body: { jobId },
        waitMillis: stopWaitMillis,
      })
    ),
});
