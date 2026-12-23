import { describe, expect, it } from "vitest";

import { renderTrace } from "./trace.ts";

describe("renderTrace", () => {
  it("names what started a job and its parent", () => {
    const rendered = renderTrace({
      sequence: 619,
      recordedAt: "2026-12-23T10:00:00.000Z",
      eventId: "job-1:1",
      task: "job_turn",
      result: "model_replied",
      jobId: "job-1",
      jobStart: "schedule",
      parent: { eventId: "event-1", subjectId: "schedule-1" },
    });

    expect(rendered).toContain(
      "  Job job-1 started by: schedule, parent Event event-1, subject schedule-1"
    );
  });

  it("names the job and the number of a Part", () => {
    const rendered = renderTrace({
      sequence: 618,
      recordedAt: "2026-12-23T10:00:00.000Z",
      eventId: "job-1:part-2",
      task: "job_turn",
      result: "model_replied",
      jobId: "job-1",
      jobStart: "owner_message",
      part: 2,
      parent: { eventId: "job-1:1" },
    });

    expect(rendered).toContain(
      "  Job job-1, Part 2, started by: owner_message, parent Event job-1:1"
    );
  });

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

  it("shows each load of a Deferred tool with how it was found, and each call of a Deferred tool", () => {
    const rendered = renderTrace({
      sequence: 621,
      recordedAt: "2026-12-15T10:00:00.000Z",
      eventId: "event-2",
      task: "reply",
      result: "ok",
      steps: [
        {
          step: 1,
          toolCalls: [
            {
              name: "load_tools",
              failed: false,
              loadedTools: [
                { tool: "settings", by: "name" },
                { tool: "change_schedule", by: "group" },
              ],
              noMatchCount: 1,
            },
          ],
        },
        {
          step: 2,
          toolCalls: [
            {
              name: "settings (op quiet_hours)",
              deferred: true,
              failed: false,
            },
          ],
        },
      ],
    });

    expect(rendered).toContain(
      "    load_tools\n      loaded settings by name\n      loaded change_schedule by group\n      words with no match: 1"
    );
    expect(rendered).toContain("    settings (op quiet_hours) (Deferred tool)");
  });
});
