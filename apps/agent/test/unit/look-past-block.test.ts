import { Effect } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { lookPastBlock } from "../../src/browser-task/look-past-block.ts";
import type { BrowserLook } from "../../src/browser/browser-look.ts";

const lookOf = (title: string, text: string): BrowserLook => ({
  url: "https://shop.example/",
  title,
  text,
  parts: [text],
  settledText: text,
  elements: [],
});

const checkScreen = lookOf(
  "One moment, please...",
  "Please wait while your request is being verified..."
);
const pageThatLoads = lookOf("", "");
const realPage = lookOf("Lamp", "Price: 750 PLN");

const seenAfter = async (looks: readonly BrowserLook[]) => {
  const waiting = [...looks];
  const seen = Effect.runPromise(
    lookPastBlock(
      Effect.sync(() => waiting.shift() ?? checkScreen),
      8000
    )
  );
  await vi.advanceTimersByTimeAsync(10_000);
  return await seen;
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("waits through a check screen and the empty page while the real page loads", async () => {
  expect(await seenAfter([checkScreen, pageThatLoads, realPage])).toBe(
    realPage
  );
});

it("gives an empty first page at once", async () => {
  expect(await seenAfter([pageThatLoads, realPage])).toBe(pageThatLoads);
});

it("gives the check screen when it stays for the whole wait", async () => {
  expect(await seenAfter([])).toBe(checkScreen);
});
