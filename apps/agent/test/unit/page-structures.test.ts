import { describe, expect, it } from "vitest";

import pages from "../../browser-trial/page-structures.json";
import { stepsOfStructure } from "./page-structure.ts";
import type { PageStructure } from "./page-structure.ts";

const structures: readonly PageStructure[] = pages;

const lastPages = structures.filter(({ step }) => step === "contact_details");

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

  it.each(lastPages)(
    "stops at the last button of $host",
    ({ forwardButton, lastingSteps }) => {
      expect(lastingSteps).toContain(forwardButton);
    }
  );

  it.each(structures)(
    "stops at no more harmless steps of $host ($step) than the record says",
    (structure) => {
      expect(stepsOfStructure(structure).falseStops).toEqual(
        structure.falseStops
      );
    }
  );
});
