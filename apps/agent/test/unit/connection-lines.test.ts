import { describe, expect, it } from "vitest";

import {
  connectionGroupsOf,
  orderedByConnection,
} from "../../src/approval/connection-lines.ts";
import {
  shownBatchLinesOf,
  batchOfCalls,
} from "../../src/approval/proposal.ts";
import type { ProposedAction } from "../../src/approval/proposal.ts";

const service = (connection: string, line: string, extra = {}) => ({
  connectionId: connection,
  line,
  ...extra,
});

const local = (line: string) => ({ connectionId: undefined, line });

describe("the groups of the lines of one message part", () => {
  it.each([
    {
      name: "one Connection and one date",
      calls: [
        service("cal", 'Calendar: create "Gym" Thu 3 Dec 08:00-10:00'),
        service("cal", 'Calendar: create "Walk" Thu 3 Dec 17:00-18:00'),
      ],
      groups: [
        {
          header: "Calendar · Thu 3 Dec",
          lines: ['create "Gym" 08:00-10:00', 'create "Walk" 17:00-18:00'],
        },
      ],
    },
    {
      name: "one Connection and two dates",
      calls: [
        service("cal", 'Calendar: create "Gym" Thu 3 Dec 08:00-10:00'),
        service("cal", 'Calendar: create "Run" Fri 4 Dec 07:00-08:00'),
      ],
      groups: [
        {
          header: "Calendar",
          lines: [
            'create "Gym" Thu 3 Dec 08:00-10:00',
            'create "Run" Fri 4 Dec 07:00-08:00',
          ],
        },
      ],
    },
    {
      name: "two Connections",
      calls: [
        service("cal", 'Calendar: create "Gym" Thu 3 Dec 08:00-10:00'),
        service("cal", 'Calendar: create "Walk" Thu 3 Dec 17:00-18:00'),
        service("notes", 'Notes: create page "Plan"'),
        service("notes", 'Notes: create page "Ideas"'),
      ],
      groups: [
        {
          header: "Calendar · Thu 3 Dec",
          lines: ['create "Gym" 08:00-10:00', 'create "Walk" 17:00-18:00'],
        },
        {
          header: "Notes",
          lines: ['create page "Plan"', 'create page "Ideas"'],
        },
      ],
    },
    {
      name: "a local tool between two Connections",
      calls: [
        service("cal", 'Calendar: create "Gym" Thu 3 Dec 08:00-10:00'),
        service("cal", 'Calendar: create "Walk" Thu 3 Dec 17:00-18:00'),
        local("Keep a note"),
      ],
      groups: [
        {
          header: "Calendar · Thu 3 Dec",
          lines: ['create "Gym" 08:00-10:00', 'create "Walk" 17:00-18:00'],
        },
        { header: undefined, lines: ["Keep a note"] },
      ],
    },
    {
      name: "one call to a Connection",
      calls: [service("cal", 'Calendar: create "Gym" Thu 3 Dec 08:00-10:00')],
      groups: [
        {
          header: undefined,
          lines: ['Calendar: create "Gym" Thu 3 Dec 08:00-10:00'],
        },
      ],
    },
    {
      name: "a name from an Owner Summary",
      calls: [
        service(
          "cal",
          'Calendar: delete "Dentist, Thu 3 Dec 10:00 +01:00" (name and time from Calendar)'
        ),
        service(
          "cal",
          'Calendar: delete "Gym, Thu 3 Dec 08:00 +01:00" (name and time from Calendar)'
        ),
      ],
      groups: [
        {
          header: "Calendar",
          lines: [
            'delete "Dentist, Thu 3 Dec 10:00 +01:00"',
            'delete "Gym, Thu 3 Dec 08:00 +01:00"',
          ],
        },
      ],
    },
    {
      name: "a time with a zone label",
      calls: [
        service(
          "cal",
          'Calendar: create "A" Thu 3 Dec 08:00-10:00 Europe/London'
        ),
        service("cal", 'Calendar: create "B" Thu 3 Dec 11:00-12:00'),
      ],
      groups: [
        {
          header: "Calendar",
          lines: [
            'create "A" Thu 3 Dec 08:00-10:00 Europe/London',
            'create "B" Thu 3 Dec 11:00-12:00',
          ],
        },
      ],
    },
    {
      name: "a range across two days",
      calls: [
        service(
          "cal",
          'Calendar: create "Trip" Thu 3 Dec 23:00 - Fri 4 Dec 01:00'
        ),
        service("cal", 'Calendar: create "B" Thu 3 Dec 11:00-12:00'),
      ],
      groups: [
        {
          header: "Calendar",
          lines: [
            'create "Trip" Thu 3 Dec 23:00 - Fri 4 Dec 01:00',
            'create "B" Thu 3 Dec 11:00-12:00',
          ],
        },
      ],
    },
    {
      name: "a date inside a quoted name",
      calls: [
        service(
          "cal",
          'Calendar: create "Fri 4 Dec 09:00" Thu 3 Dec 08:00-10:00'
        ),
        service("cal", 'Calendar: create "B" Thu 3 Dec 11:00-12:00'),
      ],
      groups: [
        {
          header: "Calendar · Thu 3 Dec",
          lines: [
            'create "Fri 4 Dec 09:00" 08:00-10:00',
            'create "B" 11:00-12:00',
          ],
        },
      ],
    },
    {
      name: "lines with no time",
      calls: [
        service("notes", 'Notes: create page "Plan"'),
        service("notes", 'Notes: create page "Ideas"'),
      ],
      groups: [
        {
          header: "Notes",
          lines: ['create page "Plan"', 'create page "Ideas"'],
        },
      ],
    },
  ])("handles $name", ({ calls, groups }) => {
    expect(connectionGroupsOf(calls)).toEqual(groups);
  });
});

const callOf = (connection: string | undefined, title: string) => ({
  toolName: connection === undefined ? "update_profile" : "call_mcp_tool",
  frozenInput: connection === undefined ? { title } : { connection, title },
});

describe("the order of the calls", () => {
  it("puts the calls of one Connection together, in the order of the first call to each Connection", () => {
    const calls = [
      callOf("a", "A1"),
      callOf("b", "B1"),
      callOf(undefined, "L1"),
      callOf("a", "A2"),
      callOf("b", "B2"),
      callOf("a", "A3"),
    ];

    expect(
      orderedByConnection(calls).map(({ frozenInput }) => frozenInput)
    ).toEqual([
      { connection: "a", title: "A1" },
      { connection: "a", title: "A2" },
      { connection: "a", title: "A3" },
      { connection: "b", title: "B1" },
      { connection: "b", title: "B2" },
      { title: "L1" },
    ]);
  });
});

describe("the lines of a Batch", () => {
  const action = (summary: string, connection?: string): ProposedAction => ({
    toolName: connection === undefined ? "update_profile" : "call_mcp_tool",
    frozenInput: connection === undefined ? {} : { connection },
    summary,
    quick: false,
  });

  it("numbers the lines across headers and starts each line with its state after a run", () => {
    const offer = batchOfCalls([
      action("Calendar: create A Thu 3 Dec 08:00-09:00", "cal"),
      action("Calendar: create B Thu 3 Dec 10:00-11:00", "cal"),
      action("Add a fact"),
    ]);

    expect(
      shownBatchLinesOf(offer, {
        choiceIndex: 0,
        actionStates: ["executed", "failed", "not_run"],
      })
    ).toBe(
      [
        "Calendar · Thu 3 Dec",
        "1. Done: create A 08:00-09:00",
        "2. Failed: create B 10:00-11:00",
        "3. Did not run: Add a fact",
      ].join("\n")
    );
  });
});
