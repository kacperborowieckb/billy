import { describe, expect, it } from "vitest";

import {
  isTooLargeToTake,
  isTooLongToRead,
} from "../../src/file/file-limits.ts";

const megabyte = 1024 * 1024;

describe("the limits of a File", () => {
  it.each([
    { byteSize: 20 * megabyte, tooLarge: false },
    { byteSize: 20 * megabyte + 1, tooLarge: true },
  ])("takes $byteSize bytes: not $tooLarge", ({ byteSize, tooLarge }) => {
    expect(isTooLargeToTake(byteSize)).toBe(tooLarge);
  });

  it.each([
    { seconds: null, tooLong: false },
    { seconds: 600, tooLong: false },
    { seconds: 601, tooLong: true },
  ])("reads $seconds seconds: not $tooLong", ({ seconds, tooLong }) => {
    expect(isTooLongToRead(seconds)).toBe(tooLong);
  });
});
