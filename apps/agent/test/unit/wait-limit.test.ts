import { expect, it, vi } from "vitest";

const pastTheVitestDefaultMillis = 1200;

const resultAfter = (millis: number) => {
  const readyAt = performance.now() + millis;
  return () => performance.now() >= readyAt;
};

it("gives a wait with no limit more than the 1 second default of Vitest", async () => {
  const isReady = resultAfter(pastTheVitestDefaultMillis);

  await Promise.all([
    vi.waitFor(() => expect(isReady()).toBe(true)),
    vi.waitUntil(isReady),
    expect.poll(isReady).toBe(true),
  ]);
});
