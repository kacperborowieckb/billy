import type {
  StopLiveViewAnswer,
  WatchLiveViewAnswer,
} from "@repo/contracts/live-view";

import { loginData } from "../telegram/telegram-app.ts";

const watchWaitMillis = 5000;
const stopWaitMillis = 6000;

const {
  watchPath = "",
  stopPath = "",
  watchPassScheme = "",
} = document.documentElement.dataset;

const jobId = new URL(window.location.href).searchParams.get("job") ?? "";

let proof = `tma ${loginData}`;

export class ViewRefusedError extends Error {
  override readonly name = "ViewRefusedError";
  readonly status: number;

  constructor(status: number) {
    super(`The live view answered ${status}`);
    this.status = status;
  }
}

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

export const watchNext = async (seenPictureId: string | undefined) => {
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

export const stopWork = () =>
  ask<StopLiveViewAnswer>(stopPath, {}, stopWaitMillis);
