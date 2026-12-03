import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";

import {
  checkTraceSelection,
  TraceSelectionInvalid,
} from "./trace-selection.ts";
import { renderNewestTraces } from "./trace.ts";

const selectionExit = (selection: Parameters<typeof checkTraceSelection>[0]) =>
  Effect.runSync(Effect.exit(checkTraceSelection(selection)));

describe("checkTraceSelection", () => {
  it("accepts Trace ids, or --since, or --last", () => {
    expect(
      Exit.isSuccess(
        selectionExit({ traces: [3], since: undefined, last: undefined })
      )
    ).toBe(true);
    expect(
      Exit.isSuccess(
        selectionExit({ traces: [], since: "2026-12-01", last: undefined })
      )
    ).toBe(true);
    expect(
      Exit.isSuccess(selectionExit({ traces: [], since: undefined, last: 5 }))
    ).toBe(true);
  });

  it("refuses no selection and a mix of Trace ids with a listing", () => {
    expect(
      selectionExit({ traces: [], since: undefined, last: undefined })
    ).toStrictEqual(
      Exit.fail(
        new TraceSelectionInvalid({
          reason: "Give --trace, --last, or --since.",
        })
      )
    );
    expect(
      selectionExit({ traces: [3], since: undefined, last: 5 })
    ).toStrictEqual(
      Exit.fail(
        new TraceSelectionInvalid({
          reason: "Use --trace, or --since and --last, not both.",
        })
      )
    );
  });
});

describe("renderNewestTraces", () => {
  it("says when no Trace matches and when more Traces match than are shown", () => {
    expect(renderNewestTraces({ traces: [], truncated: false })).toBe(
      "No Trace matches."
    );
    expect(renderNewestTraces({ traces: [], truncated: true })).toContain(
      "More Traces match than are shown."
    );
  });
});
