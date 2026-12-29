import { describe, expect, it } from "vitest";

import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import {
  fakeCancelReminderMessage,
  fakeCancelRemindersMessage,
  fakeEditReminderMessage,
} from "./fake-schedule-cancel.ts";

const reminderId = "f2cf5068-2513-4901-b660-b3be573e7f8b";

const listResult = JSON.stringify({
  timeZone: "Europe/Warsaw",
  schedules: [
    {
      scheduleId: "ac8bd8e8-d056-4d15-9fef-a6771db98681",
      action: { _tag: "NightReview" },
      noteId: null,
      setBy: "owner",
      openLoopIds: [],
      due: "Sunday 2026-12-20, 03:00",
      repeats: {
        rule: { _tag: "Daily", time: "03:00" },
        timeZone: "Europe/Warsaw",
      },
    },
    {
      scheduleId: "ceaf242d-911b-4914-ab65-40a2443f7cd6",
      action: {
        _tag: "RunPrompt",
        prompt: "Write the Brief for this morning.",
      },
      noteId: null,
      setBy: "agent",
      openLoopIds: [],
      due: "Sunday 2026-12-20, 08:00",
      repeats: {
        rule: { _tag: "Daily", time: "08:00" },
        timeZone: "Europe/Warsaw",
      },
    },
    {
      scheduleId: reminderId,
      action: { _tag: "SendText", text: "buy the gift" },
      noteId: null,
      setBy: "owner",
      openLoopIds: [],
      due: "Saturday 2026-12-19, 21:10",
      repeats: null,
    },
  ],
});

const cancelResult = JSON.stringify({
  scheduleId: reminderId,
  action: { _tag: "SendText", text: "buy the gift" },
  state: "cancelled",
  shortDue: "Sat 21:10",
});

const calledTool = (message: unknown) => {
  const { tool_calls: calls } = message as {
    tool_calls: { function: { name: string; arguments: string } }[];
  };
  const [call] = calls;
  return {
    name: call?.function.name,
    input: JSON.parse(call?.function.arguments ?? "null"),
  };
};

describe("fakeCancelReminderMessage", () => {
  it("lists the Schedules first", () => {
    expect(
      calledTool(fakeCancelReminderMessage("cancel reminder: gift", undefined))
    ).toStrictEqual({ name: schedulesToolName, input: { op: "list" } });
  });

  it("cancels the matching Reminder from a list with other Actions", () => {
    expect(
      calledTool(fakeCancelReminderMessage("cancel reminder: gift", listResult))
    ).toStrictEqual({
      name: schedulesToolName,
      input: { op: "cancel", scheduleId: reminderId },
    });
  });

  it("answers with the text of the cancelled Reminder", () => {
    expect(
      fakeCancelReminderMessage("cancel reminder: gift", cancelResult)
    ).toStrictEqual({
      role: "assistant",
      content: "Cancelled Reminder: buy the gift",
    });
  });

  it("answers that no Reminder matches when no text contains the words", () => {
    expect(
      fakeCancelReminderMessage("cancel reminder: ferry", listResult)
    ).toStrictEqual({
      role: "assistant",
      content: "No Reminder matches: ferry",
    });
  });
});

describe("fakeCancelRemindersMessage", () => {
  it("cancels each matching Reminder in one call, and answers with the count", () => {
    expect(
      calledTool(
        fakeCancelRemindersMessage("cancel reminders: gift", listResult)
      )
    ).toStrictEqual({
      name: schedulesToolName,
      input: { op: "cancel", scheduleIds: [reminderId] },
    });
    expect(
      fakeCancelRemindersMessage(
        "cancel reminders: gift",
        JSON.stringify({ state: "cancelled", cancelledCount: 5 })
      )
    ).toStrictEqual({ role: "assistant", content: "Cancelled Reminders: 5" });
  });
});

describe("fakeEditReminderMessage", () => {
  it("changes the matching Reminder from a list with other Actions", () => {
    expect(
      calledTool(
        fakeEditReminderMessage(
          "edit reminder: gift => buy flowers",
          listResult
        )
      )
    ).toStrictEqual({
      name: schedulesToolName,
      input: {
        op: "change",
        scheduleId: reminderId,
        action: { _tag: "SendText", text: "buy flowers" },
      },
    });
  });
});
