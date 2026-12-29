import { expect, it, vi } from "vitest";

const pastTheVitestDefaultMillis = 1200;

const resultAfter = (millis: number) => {
  const readyAt = performance.now() + millis;
  return () => performance.now() >= readyAt;
};

it("waits for a result that comes after the 1 second default of Vitest", async () => {
  const isReady = resultAfter(pastTheVitestDefaultMillis);

  await vi.waitFor(() => expect(isReady()).toBe(true));
});

it("gives waitUntil and expect.poll the same longer limit", async () => {
  const isReady = resultAfter(pastTheVitestDefaultMillis);

  await Promise.all([vi.waitUntil(isReady), expect.poll(isReady).toBe(true)]);
});
