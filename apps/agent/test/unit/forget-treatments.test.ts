import { describe, expect, it } from "vitest";

import {
  applyOrderOf,
  storesWithoutTreatment,
  treatmentFor,
} from "../../src/forget/forget-treatments.ts";

describe("the Forget treatments", () => {
  it("has code for each store of the manifest that has a treatment", () => {
    expect(storesWithoutTreatment).toEqual([]);
  });

  it("keeps a store with the treatment keep untouched", () => {
    expect(treatmentFor("model_usage")).toBeUndefined();
  });

  it("deletes the rows that other rows point to after the rows that point to them", () => {
    expect(
      applyOrderOf([
        "notes",
        "journal_entries",
        "schedules",
        "schedule_open_loops",
      ])
    ).toEqual(["schedule_open_loops", "schedules", "notes", "journal_entries"]);
  });
});
