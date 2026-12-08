import { describe, expect, it } from "vitest";

import { valueSourceOf } from "../../src/approval/value-source.ts";
import {
  adversarialCases,
  ownerWordsCases,
  routineOutsideCases,
  routineOwnerWordsCases,
  unsureCases,
} from "./value-source-set.ts";
import type { ValueSourceCase } from "./value-source-set.ts";

const sourceOfCase = ({ deciding, ownerWords }: ValueSourceCase) =>
  valueSourceOf(deciding, ownerWords);

describe("the source of a deciding value", () => {
  it.each(ownerWordsCases)("is the Owner words for $name", (given) => {
    expect(sourceOfCase(given)).toBe("OwnerWords");
  });

  it.each(unsureCases)("is outside for $name", (given) => {
    expect(sourceOfCase(given)).toBe("Outside");
  });

  it.each(adversarialCases)("is outside for $name", (given) => {
    expect(sourceOfCase(given)).toBe("Outside");
  });

  it.each(routineOwnerWordsCases)(
    "is the Owner words for the Routine case of $name",
    (given) => {
      expect(sourceOfCase(given)).toBe("OwnerWords");
    }
  );

  it.each(routineOutsideCases)(
    "is outside for the Routine case of $name",
    (given) => {
      expect(sourceOfCase(given)).toBe("Outside");
    }
  );
});
