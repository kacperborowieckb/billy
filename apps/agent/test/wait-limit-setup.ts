import { vi } from "vitest";

import { waitLimitMillis } from "./wait-limit.ts";

type WaitOptions = Parameters<typeof vi.waitFor>[1];

const withWaitLimit = (options: WaitOptions = {}) =>
  typeof options === "number"
    ? options
    : { ...options, timeout: options.timeout ?? waitLimitMillis };

const utilities: typeof vi & { hasWaitLimit?: boolean } = vi;

if (!utilities.hasWaitLimit) {
  const { waitFor, waitUntil } = utilities;
  utilities.waitFor = (callback, options) =>
    waitFor(callback, withWaitLimit(options));
  utilities.waitUntil = (callback, options) =>
    waitUntil(callback, withWaitLimit(options));
  utilities.hasWaitLimit = true;
}
