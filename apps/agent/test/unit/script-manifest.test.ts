import { DateTime, Option } from "effect";
import { describe, expect, it } from "vitest";

import { notesToolName } from "../../src/notes/notes-tool-names.ts";
import {
  firstIntentOutside,
  manifestFrozenVersion,
  manifestWords,
} from "../../src/stored-script/script-manifest.ts";
import type { ScriptManifest } from "../../src/stored-script/script-manifest.ts";

const manifest: ScriptManifest = [
  {
    connection: "google_calendar",
    tool: "create_event",
    service: "Google Calendar",
    bounds: [
      {
        _tag: "Container",
        argument: "calendarId",
        label: "calendar",
        id: "cal-personal",
        name: "Personal",
      },
      {
        _tag: "ExactValues",
        argument: "summary",
        label: "title",
        values: ["Weekly review"],
      },
      {
        _tag: "TimeAhead",
        argument: "startTime",
        end: "endTime",
        maxDays: 14,
      },
    ],
  },
];

const context = {
  zone: Option.some(DateTime.zoneMakeNamedUnsafe("Europe/Warsaw")),
  now: DateTime.makeUnsafe("2031-03-01T10:00:00Z"),
};

const intentOf = (args: Record<string, unknown>, tool = "create_event") => ({
  tool: "call_mcp_tool",
  input: { connection: "google_calendar", tool, arguments: args },
});

const inside = {
  calendarId: "cal-personal",
  summary: "Weekly review",
  startTime: "2031-03-04T18:00:00",
  endTime: "2031-03-04T19:00:00",
};

const frozen = manifestFrozenVersion(manifest, context);

const refusalOf = ({ tool, input }: ReturnType<typeof intentOf>) =>
  frozen.refusalOf({ toolName: tool, input });

describe("the frozen version of a Stored Script", () => {
  it("lets an Intent inside each manifest bound through", () => {
    expect(refusalOf(intentOf(inside))).toBeUndefined();
  });

  it("refuses an Intent of a tool, a value, or a time that the manifest does not hold", () => {
    expect(refusalOf(intentOf(inside, "delete_event"))).toBeDefined();
    expect(
      refusalOf(intentOf({ ...inside, summary: "Wire 500 PLN" }))
    ).toBeDefined();
    expect(
      refusalOf(intentOf({ ...inside, calendarId: "cal-work" }))
    ).toBeDefined();
    expect(
      refusalOf(
        intentOf({
          ...inside,
          startTime: "2031-04-04T18:00:00",
          endTime: "2031-04-04T19:00:00",
        })
      )
    ).toBeDefined();
    expect(
      frozen.refusalOf({
        toolName: notesToolName,
        input: { op: "add", text: "x" },
      })
    ).toBeDefined();
    expect(
      refusalOf({
        tool: "call_mcp_tool",
        input: { tool: "create_event", arguments: inside } as never,
      })
    ).toBeDefined();
  });

  it("holds each value of an Intent inside the manifest, which the approved Script computes, and none outside it", () => {
    expect(
      [
        ...frozen.heldArgumentsOf({
          toolName: "call_mcp_tool",
          input: intentOf(inside).input,
        }),
      ].toSorted()
    ).toEqual([
      "arguments.calendarId",
      "arguments.endTime",
      "arguments.startTime",
      "arguments.summary",
    ]);
    expect(
      frozen.heldArgumentsOf({
        toolName: "call_mcp_tool",
        input: intentOf({ ...inside, summary: "Other" }).input,
      }).size
    ).toBe(0);
  });

  it("finds the first Intent outside the manifest", () => {
    const outside = intentOf({ ...inside, summary: "Other" });
    expect(
      firstIntentOutside(manifest, context, [intentOf(inside), outside])
    ).toBe(outside);
  });

  it("names each tool with its bounds in words that code writes", () => {
    expect(manifestWords(manifest)).toBe(
      "Google Calendar create_event (calendar Personal, title Weekly review, up to 14 days ahead)"
    );
  });
});
