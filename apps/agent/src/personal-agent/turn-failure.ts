import type { Redactor } from "../tracing/redactor.ts";
import type { FailureKind, SendFailureKind } from "./storage-values.ts";
import { modelFailureReason } from "./turn-record.ts";
import type { ModelFailure } from "./turn-record.ts";

export const unconfirmedSendReason =
  "A send started but the Channel did not confirm it, so the agent did not send again";

export const stepsNotKeptReason =
  "Turn progress did not keep the steps of the finished run";

export interface TurnFailure {
  readonly kind: FailureKind;
  readonly reason: string;
  readonly httpStatus?: number | undefined;
  readonly modelId?: string | undefined;
}

export const modelTurnFailureOf = (
  error: ModelFailure,
  redactor: Redactor["Service"]
): TurnFailure => ({
  ...(error._tag === "StepLimitReached"
    ? { kind: "step_limit" }
    : error.errorKind),
  reason: modelFailureReason(error, redactor),
  modelId: error.modelId,
});

export interface FailedSend {
  readonly reason: string;
  readonly httpStatus?: number | undefined;
  readonly failureKind?: SendFailureKind | undefined;
}

export const unconfirmedSend = {
  reason: unconfirmedSendReason,
  failureKind: "send_unconfirmed",
} as const satisfies FailedSend;

export const sendFailureOf = ({
  reason,
  httpStatus,
  failureKind = "send_failed",
}: FailedSend): TurnFailure => ({ kind: failureKind, reason, httpStatus });
