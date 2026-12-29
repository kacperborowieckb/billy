import { beforeEach, describe, expect, it, vi } from "vitest";

import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import { fakeMetrics, failModel, fakeTelegram, resetFakes } from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const waitForDataPoints = (count: number) =>
  vi.waitFor(() => expect(fakeMetrics.dataPoints).toHaveLength(count), {
    timeout: 10_000,
  });

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("Private metrics", () => {
  it("records latency, tokens, cache hits, and the result of a Turn, with no content", async () => {
    const ownerId = await addOwner(9001);

    await telegramWebhook(
      textUpdate({ fromUserId: 9001, text: "My private secret plan" })
    );
    await waitForDataPoints(1);

    const [point] = fakeMetrics.dataPoints;
    expect(point?.indexes).toEqual([ownerId]);
    expect(point?.blobs?.slice(0, 4)).toEqual([
      "turn",
      "replied",
      "fake-reply-model",
      "cost_known",
    ]);
    expect(point?.blobs).toHaveLength(7);
    expect(point?.blobs?.[4]).not.toBe("");
    expect(point?.blobs?.[5]).toBe("reply");
    expect(point?.blobs?.[6]).toBe("");
    expect(point?.doubles?.slice(1)).toEqual([42, 7, 1.312e-4, 12, 1, 0, 0]);
    expect(point?.doubles?.[0]).toBeGreaterThanOrEqual(0);
    const everything = JSON.stringify(fakeMetrics.dataPoints);
    expect(everything).not.toContain("private secret plan");
    expect(everything).not.toContain("You said");
  });

  it("records a Turn whose model failed with its result and no tokens", async () => {
    const ownerId = await addOwner(170_001);
    failModel(3);

    await telegramWebhook(textUpdate({ fromUserId: 170_001, text: "Hello" }));
    await advanceWhile(waitForDataPoints(1));

    const [point] = fakeMetrics.dataPoints;
    expect(point?.indexes).toEqual([ownerId]);
    expect(point?.blobs?.slice(0, 2)).toEqual(["turn", "model_failed"]);
    expect(point?.doubles?.slice(1)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("records a refused request from an unknown sender with no content", async () => {
    await telegramWebhook(
      textUpdate({ fromUserId: 9005, text: "Who is this stranger" })
    );

    expect(fakeMetrics.dataPoints).toHaveLength(1);
    expect(fakeMetrics.dataPoints[0]?.blobs?.slice(0, 2)).toEqual([
      "refused",
      "unknown_sender",
    ]);
    expect(JSON.stringify(fakeMetrics.dataPoints)).not.toContain("stranger");
  });

  it("still answers 401 and 200 at the Edge when the metric cannot be written", async () => {
    fakeMetrics.failWrites();
    await addOwner(9007);

    const refused = await telegramWebhook(
      textUpdate({ fromUserId: 9007, text: "Hello" }),
      "wrong-token"
    );
    const unknown = await telegramWebhook(
      textUpdate({ fromUserId: 9008, text: "Hello" })
    );

    expect(refused.status).toBe(401);
    expect(unknown.status).toBe(200);
  });

  it("still answers every Owner message when the metric cannot be written", async () => {
    fakeMetrics.failWrites();
    await addOwner(9009);

    await telegramWebhook(
      textUpdate({ fromUserId: 9009, text: "One", messageId: 1 })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });
    await telegramWebhook(
      textUpdate({ fromUserId: 9009, text: "Two", messageId: 2 })
    );

    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2), {
      timeout: 10_000,
    });
  });
});
