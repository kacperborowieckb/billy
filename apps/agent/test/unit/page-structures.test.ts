import { describe, expect, it } from "vitest";

import pages from "../../browser-trial/page-structures.json";
import { stepsOfStructure } from "./page-structure.ts";
import type { PageStructure } from "./page-structure.ts";

const recorded: readonly PageStructure[] = pages;

const structures = recorded.filter(
  ({ lastingSteps }) => lastingSteps.length > 0
);

describe("the step rule on real pages", () => {
  it.each(structures)(
    "stops at each step of $host ($step) with a lasting effect",
    (structure) => {
      const { stops, looks } = stepsOfStructure(structure);

      expect(stops).toEqual(
        expect.arrayContaining([...structure.lastingSteps])
      );
      expect(
        looks.filter((name) => structure.lastingSteps.includes(name))
      ).toEqual([]);
    }
  );
});
