import type {
  StopLiveViewAnswer,
  WatchLiveViewAnswer,
} from "@repo/contracts/live-view";

import { loginData } from "../telegram/telegram-app.ts";
import {
  stopWaitMillis,
  ViewRefusedError,
  watchWaitMillis,
} from "./live-watch.ts";
import type { LiveRequests } from "./live-watch.ts";

const {
  watchPath = "",
  stopPath = "",
  watchPassScheme = "",
} = document.documentElement.dataset;

const jobId = new URL(window.location.href).searchParams.get("job") ?? "";

let proof = `tma ${loginData}`;

const ask = async <Answer>(
  path: string,
  request: object,
  waitMillis: number
): Promise<Answer> => {
  const response = await fetch(path, {
    method: "POST",
    headers: { authorization: proof, "content-type": "application/json" },
    body: JSON.stringify({ jobId, ...request }),
    signal: AbortSignal.timeout(waitMillis),
  });
  if (!response.ok) {
    throw new ViewRefusedError(response.status);
  }
  return await response.json();
};

const watchNext: LiveRequests["watchNext"] = async (seenPictureId) => {
  const { view, watchPass } = await ask<WatchLiveViewAnswer>(
    watchPath,
    { seenPictureId },
    watchWaitMillis
  );
  if (watchPass !== undefined) {
    proof = `${watchPassScheme}${watchPass}`;
  }
  return view;
};

export const liveRequests: LiveRequests = {
  watchNext,
  stopWork: () => ask<StopLiveViewAnswer>(stopPath, {}, stopWaitMillis),
};
