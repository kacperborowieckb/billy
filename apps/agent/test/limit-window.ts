import { inject, it, vi } from "vitest";

type RateLimitBinding = {
  [Name in keyof Env]-?: Env[Name] extends RateLimit ? Name : never;
}[keyof Env];

const periodMillisOf = (binding: RateLimitBinding) => {
  const periodSeconds = inject("rateLimitPeriodSeconds")[binding];
  if (periodSeconds === undefined) {
    throw new Error(`wrangler.jsonc has no ratelimits binding ${binding}`);
  }
  return periodSeconds * 1000;
};

const roomMillisOf = (periodMillis: number) => periodMillis / 6;

const currentWindow = (periodMillis: number) =>
  Math.floor(vi.getRealSystemTime() / periodMillis);

const millisLeftInWindow = (periodMillis: number) =>
  periodMillis - (vi.getRealSystemTime() % periodMillis);

const awaitRoomInWindow = async (periodMillis: number) => {
  const millisLeft = millisLeftInWindow(periodMillis);
  if (millisLeft < roomMillisOf(periodMillis)) {
    await scheduler.wait(millisLeft);
  }
};

export const itInOneLimitWindow = (
  name: string,
  binding: RateLimitBinding,
  body: () => Promise<void>
) => {
  const periodMillis = periodMillisOf(binding);
  return it(
    name,
    async () => {
      await awaitRoomInWindow(periodMillis);
      const window = currentWindow(periodMillis);
      try {
        await body();
      } catch (error) {
        if (currentWindow(periodMillis) !== window) {
          throw new Error(
            `The test ran past its ${binding} window of ${periodMillis} ms`,
            { cause: error }
          );
        }
        throw error;
      }
    },
    roomMillisOf(periodMillis) * 2
  );
};
