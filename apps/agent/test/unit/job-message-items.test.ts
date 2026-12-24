import { describe, expect, it } from "vitest";

import { albumItemsOf } from "../../src/background-job/job-message-items.ts";

const albumSizesOf = (count: number) =>
  albumItemsOf(
    Array.from({ length: count }, (_, index) => ({
      fileId: `file-${index}`,
      caption: `Picture ${index}`,
    }))
  ).map((item) => ("pictures" in item ? item.pictures.length : 0));

describe("A large album", () => {
  it.each([
    [2, [2]],
    [10, [10]],
    [11, [9, 2]],
    [12, [10, 2]],
    [21, [10, 9, 2]],
  ])(
    "of %i pictures is split so that no picture stays alone",
    (count, sizes) => {
      expect(albumSizesOf(count)).toEqual(sizes);
    }
  );
});
