import { APICallError } from "ai";

import type { FailedModelCall } from "../src/model-gateway/model-error-kind.ts";

const shownTextLength = 300;

const errorTextOf = (cause: unknown) => {
  if (APICallError.isInstance(cause)) {
    return `${cause.message} ${cause.responseBody ?? ""}`;
  }
  return cause instanceof Error ? cause.message : "";
};

export const modelFailureDetail = (
  { errorKind: { kind, httpStatus }, cause }: FailedModelCall,
  redact: (text: string) => string
) => {
  const status = httpStatus === undefined ? kind : `HTTP ${httpStatus}`;
  const text = redact(errorTextOf(cause))
    .replaceAll(/\s+/gu, " ")
    .trim()
    .slice(0, shownTextLength);
  return text === "" ? status : `${status}: ${text}`;
};
