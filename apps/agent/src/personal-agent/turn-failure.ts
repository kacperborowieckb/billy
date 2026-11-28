import type { Redactor } from "../tracing/redactor.ts";
import type { FailureKind } from "./storage-values.ts";
import { modelFailureReason } from "./turn-record.ts";
import type { ModelFailure } from "./turn-record.ts";

export const unconfirmedSendReason =
  "A send started but Telegram did not confirm it, so the agent did not send again";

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

interface FailedSend {
  readonly reason: string;
  readonly httpStatus?: number | undefined;
}

export const sendFailureOf = ({
  reason,
  httpStatus,
}: FailedSend): TurnFailure => ({
  kind: reason === unconfirmedSendReason ? "send_unconfirmed" : "send_failed",
  reason,
  httpStatus,
});
