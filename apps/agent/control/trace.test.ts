import { describe, expect, it } from "vitest";

import { renderTrace } from "./trace.ts";

describe("renderTrace", () => {
  it("shows the read tools of a Script run, counted in their first order", () => {
    const rendered = renderTrace({
      sequence: 620,
      recordedAt: "2026-12-11T10:00:00.000Z",
      eventId: "event-1",
      task: "reply",
      result: "ok",
      steps: [
        {
          step: 1,
          toolCalls: [
            {
              name: "run_script",
              failed: false,
              scriptReadTools: [
                "search_web",
                "read_page",
                "read_page",
                "read_page",
              ],
            },
          ],
        },
      ],
    });

    expect(rendered).toContain(
      "    run_script\n      script reads: search_web x1, read_page x3"
    );
  });
});
