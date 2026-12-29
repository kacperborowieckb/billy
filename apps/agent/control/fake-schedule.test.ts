import { describe, expect, it } from "vitest";

import { fakeScheduleMessage } from "./fake-schedule.ts";

const systemText =
  "Current local time of the Owner: Saturday 2026-12-19, 21:09 (Europe/Warsaw)";

const scheduleArgumentsOf = (message: unknown) => {
  const { tool_calls: calls } = message as {
    readonly tool_calls: readonly {
      readonly function: { readonly arguments: string };
    }[];
  };
  return JSON.parse(calls[0]?.function.arguments ?? "{}") as unknown;
};

describe("fakeScheduleMessage", () => {
  it("sets a remind: Reminder for the next local minute", () => {
    expect(
      scheduleArgumentsOf(
        fakeScheduleMessage("remind: buy the gift", undefined, systemText)
      )
    ).toEqual({
      op: "set",
      action: { _tag: "SendText", text: "buy the gift" },
      localDueTime: "2026-12-19T21:10",
    });
  });

  it("sets a remind later: Reminder far in the future, whatever the local time", () => {
    expect(
      scheduleArgumentsOf(
        fakeScheduleMessage("remind later: buy the gift", undefined, systemText)
      )
    ).toEqual({
      op: "set",
      action: { _tag: "SendText", text: "buy the gift" },
      localDueTime: "2099-01-01T09:00",
    });
  });
});
