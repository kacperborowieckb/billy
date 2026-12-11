import {
  APICallError,
  EmptyResponseBodyError,
  InvalidResponseDataError,
  JSONParseError,
  NoContentGeneratedError,
  TypeValidationError,
} from "ai";

export interface ModelErrorKind {
  readonly kind:
    | "model_timeout"
    | "turn_time_limit"
    | "gateway_error"
    | "invalid_output"
    | "model_error";
  readonly httpStatus?: number | undefined;
}

export interface FailedModelCall {
  readonly errorKind: ModelErrorKind;
  readonly cause: unknown;
}

export const attemptTimedOut = "timeout";

export const turnTimeLimitReached = "turn_time_limit";

const isUnusableAnswer = (cause: unknown) =>
  EmptyResponseBodyError.isInstance(cause) ||
  InvalidResponseDataError.isInstance(cause) ||
  JSONParseError.isInstance(cause) ||
  NoContentGeneratedError.isInstance(cause) ||
  TypeValidationError.isInstance(cause);

const isSuccessStatus = (status: number) => status >= 200 && status < 300;

export const modelCallErrorKindOf = (cause: unknown): ModelErrorKind => {
  if (cause === turnTimeLimitReached) {
    return { kind: "turn_time_limit" };
  }
  if (cause === attemptTimedOut) {
    return { kind: "model_timeout" };
  }
  if (APICallError.isInstance(cause)) {
    const { statusCode } = cause;
    return {
      kind:
        statusCode !== undefined && isSuccessStatus(statusCode)
          ? "invalid_output"
          : "gateway_error",
      httpStatus: statusCode,
    };
  }
  return { kind: isUnusableAnswer(cause) ? "invalid_output" : "gateway_error" };
};
