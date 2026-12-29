import { Context } from "effect";

export const modelAttempts = 3;

export const attemptTimeoutMillis = 30_000;

export const firstRetryDelayMillis = 1000;

export const ModelAttempts = Context.Reference<number>("ModelAttempts", {
  defaultValue: () => modelAttempts,
});

export const ModelRetryDelay = Context.Reference<number>("ModelRetryDelay", {
  defaultValue: () => firstRetryDelayMillis,
});

export const ModelAttemptTimeout = Context.Reference<number>(
  "ModelAttemptTimeout",
  { defaultValue: () => attemptTimeoutMillis }
);
