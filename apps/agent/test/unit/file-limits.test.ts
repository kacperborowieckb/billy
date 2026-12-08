import { describe, expect, it } from "vitest";

import {
  isTooLargeToTake,
  isTooLongToRead,
  lacksPageCount,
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
    { durationSeconds: null, pageCount: null, tooLong: false },
    { durationSeconds: 600, pageCount: null, tooLong: false },
    { durationSeconds: 601, pageCount: null, tooLong: true },
    { durationSeconds: null, pageCount: 30, tooLong: false },
    { durationSeconds: null, pageCount: 31, tooLong: true },
  ])(
    "reads $durationSeconds seconds and $pageCount pages: not $tooLong",
    ({ tooLong, ...length }) => {
      expect(isTooLongToRead(length)).toBe(tooLong);
    }
  );

  it.each([
    { kind: "pdf" as const, pageCount: null, lacks: true },
    { kind: "pdf" as const, pageCount: 3, lacks: false },
    { kind: "photo" as const, pageCount: null, lacks: false },
  ])("needs a page count for $kind: $lacks", ({ lacks, ...file }) => {
    expect(lacksPageCount(file)).toBe(lacks);
  });
});
