import type { PageDrawing, PageSource } from "../page-drawing.ts";
import type { PageUpdateState } from "../page-update.ts";
import { loginData } from "./telegram-app.ts";

export interface LastValues {
  readonly version: number;
  readonly drawing: PageDrawing;
  readonly update?: PageUpdateState;
}

export class RequestRefusedError extends Error {
  override readonly name = "RequestRefusedError";
  readonly status: number;

  constructor(status: number) {
    super(`The request answered ${status}`);
    this.status = status;
  }
}

const {
  lastValuesPath = "",
  currentSourcePath = "",
  updatePath = "",
} = document.documentElement.dataset;

const pageId = new URL(window.location.href).searchParams.get("page") ?? "";

const ask = async <Answer>(
  path: string,
  request: Readonly<Record<string, string | number>>
): Promise<Answer> => {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      authorization: `tma ${loginData}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    throw new RequestRefusedError(response.status);
  }
  return await response.json();
};

export const readLastValues = () => ask<LastValues>(lastValuesPath, { pageId });

export const startUpdate = async () => {
  const answer = await ask<{ readonly update: PageUpdateState }>(updatePath, {
    pageId,
  });
  return answer.update;
};

export const readCurrentSource = async (version: number, source: string) => {
  const answer = await ask<{ readonly source: PageSource }>(currentSourcePath, {
    pageId,
    version,
    source,
  });
  return answer.source;
};
