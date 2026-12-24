import type { PageDrawing, PageSource } from "../page-drawing.ts";
import type { PageUpdateState } from "../page-update.ts";
import { loginData } from "./telegram-app.ts";

export type SharedForm = "pdf" | "picture" | "csv";

export type ShownSource = Pick<PageSource, "problem" | "readAt">;

export type ShareAnswer =
  | { readonly _tag: "SentToChat" }
  | { readonly _tag: "NotCopied"; readonly reason: string };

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
  sharePath = "",
  updatePath = "",
  askPath = "",
} = document.documentElement.dataset;

const pageId = new URL(window.location.href).searchParams.get("page") ?? "";

const ask = async <Answer>(path: string, request: object): Promise<Answer> => {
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

export const askAboutPage = async () => {
  const { asked } = await ask<{ readonly asked: boolean }>(askPath, { pageId });
  if (!asked) {
    throw new Error("The question about the page was not sent");
  }
};

export const readCurrentSource = async (version: number, source: string) => {
  const answer = await ask<{ readonly source: PageSource }>(currentSourcePath, {
    pageId,
    version,
    source,
  });
  return answer.source;
};

export const sharePage = (
  version: number,
  form: SharedForm,
  shown: Readonly<Record<string, ShownSource>>
) => ask<ShareAnswer>(sharePath, { pageId, version, form, shown });
