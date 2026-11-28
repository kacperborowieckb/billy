import { Context } from "effect";

export const modelAttempts = 3;

export const attemptTimeoutMillis = 30_000;

export const ModelAttemptTimeout = Context.Reference<number>(
  "ModelAttemptTimeout",
  { defaultValue: () => attemptTimeoutMillis }
);
