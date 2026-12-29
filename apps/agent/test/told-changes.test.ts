import { beforeEach, describe, expect, it } from "vitest";

import {
  notesOperationKey,
  notesToolName,
} from "../src/notes/notes-tool-names.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { deviceClient, rowsOf } from "./device-client.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeMetrics,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  ownerInWarsaw,
  seededNoteText,
  seedNoteAndReminder,
} from "./owner-with-data.ts";
import { withTold } from "./receipt-lines.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const reminderOf = (text: string) => ({
  callTool: schedulesToolName,
  input: {
    op: "set",
    action: { _tag: "SendText", text },
    localDueTime: "2099-01-01T09:00",
    ownerAskedForSchedule: true,
  },
});

const idleInbox = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

const says = async (userId: number, ownerId: string, text: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await idleInbox(ownerId);
};

const forwardsAndSays = async (
  userId: number,
  ownerId: string,
  text: string
) => {
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: "The dentist moved to Thursday at 9",
      messageId: 78,
      forwardOrigin: {
        type: "user",
        sender_user: { id: 5, is_bot: false, first_name: "Ana" },
        date: 1_794_000_000,
      },
    })
  );
  await says(userId, ownerId, text);
};

const newestInApp = async (ownerId: string) => {
  const app = await deviceClient(ownerId);
  const { items } = await app.read({ _tag: "ReadNewest" });
  const item = items.findLast(({ _tag }) => _tag === "BillyText");
  return item?._tag === "BillyText"
    ? { text: item.text, buttons: item.undoButtons ?? [] }
    : undefined;
};

const newestInTelegram = () => {
  const body = fakeTelegram.sent.at(-1)?.body;
  return {
    text: body?.text,
    buttons: body?.reply_markup?.inline_keyboard ?? [],
  };
};

const expectInBothChannels = async (ownerId: string, text: string) => {
  expect(newestInTelegram()).toEqual({ text, buttons: [] });
  expect(await newestInApp(ownerId)).toEqual({ text, buttons: [] });
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeApp.useMobileChannel();
});

describe("a message about a change", { timeout: 60_000 }, () => {
  it.each([
    {
      name: "a Reminder",
      userId: 115_401,
      request: "remind me to Pay Ana at 09:00 on 2099-01-01",
      change: reminderOf("Pay Ana"),
    },
    {
      name: "a Note",
      userId: 115_402,
      request: "note: The ferry leaves at 9",
      change: {
        callTool: notesToolName,
        input: { op: "add", text: "The ferry leaves at 9" },
      },
    },
    {
      name: "a Routine",
      userId: 115_403,
      request: "help me read 20 minutes, ask at 21:00",
      change: {
        callTool: changeRoutineToolName,
        input: {
          op: "set_up",
          values: { name: "Read 20 minutes", checkInTime: "21:00" },
        },
      },
    },
  ])(
    "has only the text of Billy after $name that the Owner asked for",
    async ({ userId, request, change }) => {
      const ownerId = await ownerInWarsaw(userId);
      scriptModel([change, { say: "All set." }]);

      await says(userId, ownerId, request);

      await expectInBothChannels(ownerId, "All set.");
      expect(
        await rowsOf(ownerId, "SELECT undone_at FROM receipt_undos")
      ).toEqual([{ undone_at: null }]);
    }
  );

  it("can be only a reaction after a Note that the Owner asked for", async () => {
    const ownerId = await ownerInWarsaw(115_404);
    scriptModel([
      {
        callTool: notesToolName,
        input: { op: "add", text: "The ferry leaves at 9" },
      },
      { callTool: reactToolName, input: { emoji: "👍" } },
    ]);

    await says(115_404, ownerId, "note: the ferry leaves at 9");

    expect(fakeTelegram.reactions).toHaveLength(1);
    expect(fakeTelegram.sent).toEqual([]);
  });

  it.each([
    {
      name: "adds one sentence when the text leaves the change out",
      userId: 115_405,
      text: "I read it.",
      sent: withTold(
        "I read it.",
        'I set the reminder "Dentist" for Thu 09:00.'
      ),
    },
    {
      name: "adds nothing when the text names the change",
      userId: 115_406,
      text: "I set a reminder for the dentist.",
      sent: "I set a reminder for the dentist.",
    },
    {
      name: "adds nothing when one sentence gives the day and the time of the Reminder",
      userId: 115_411,
      text: "Set, you'll get it Thursday at 9:00.",
      sent: "Set, you'll get it Thursday at 9:00.",
    },
    {
      name: "adds one sentence when only a sentence about something else holds the time",
      userId: 115_413,
      text: "The clinic closes at 9:00.",
      sent: withTold(
        "The clinic closes at 9:00.",
        'I set the reminder "Dentist" for Thu 09:00.'
      ),
    },
    {
      name: "adds one sentence when the text gives another time",
      userId: 115_412,
      text: "Set, you'll get it Thursday at 21:00.",
      sent: withTold(
        "Set, you'll get it Thursday at 21:00.",
        'I set the reminder "Dentist" for Thu 09:00.'
      ),
    },
  ])(
    "$name, for a change with a value from outside text",
    async ({ userId, text, sent }) => {
      const ownerId = await ownerInWarsaw(userId);
      scriptModel([reminderOf("Dentist"), { say: text }]);

      await forwardsAndSays(userId, ownerId, "look at this");

      await expectInBothChannels(ownerId, sent);
    }
  );

  it("counts a silent change in the Operator metrics when the reply is a reaction", async () => {
    const ownerId = await ownerInWarsaw(115_410);
    scriptModel([
      {
        callTool: notesToolName,
        input: {
          op: "close_loop",
          noteIds: ["00000000-0000-4000-8000-000000000000"],
          reason: "done",
          onYourOwnInitiative: true,
        },
      },
      { callTool: reactToolName, input: { emoji: "👍" } },
    ]);

    await says(115_410, ownerId, "thanks");

    expect(fakeTelegram.reactions).toHaveLength(1);
    expect(
      fakeMetrics.dataPoints
        .filter(({ blobs }) => blobs?.[0] === "receipt_item")
        .map(({ blobs }) => [blobs?.[1], blobs?.[3]])
    ).toEqual([["not_done", notesOperationKey("close_loop")]]);
  });

  it("tells a follow-up after outside text when the text names only its note", async () => {
    const ownerId = await ownerInWarsaw(115_409);
    const { noteId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTool: schedulesToolName,
        input: {
          op: "set",
          action: { _tag: "RunPrompt", prompt: "Look at it" },
          localDueTime: "2099-01-01T09:00",
          openLoopIds: [noteId],
        },
      },
      { say: `I read your note "${seededNoteText}".` },
    ]);

    await forwardsAndSays(115_409, ownerId, "look at this");

    await expectInBothChannels(
      ownerId,
      withTold(
        `I read your note "${seededNoteText}".`,
        `I set Thu 09:00 as the time to look again at "${seededNoteText}".`
      )
    );
  });

  it("says that a change failed when the model says that it is done", async () => {
    const ownerId = await ownerInWarsaw(115_407);
    await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTool: notesToolName,
        input: {
          op: "close_loop",
          noteIds: ["00000000-0000-4000-8000-000000000000"],
          reason: "done",
        },
      },
      { say: "Done, I closed the seeded task." },
    ]);

    await says(115_407, ownerId, "close the seeded task");

    await expectInBothChannels(
      ownerId,
      withTold(
        "Done, I closed the seeded task.",
        "I could not mark a note as done."
      )
    );
  });

  it("says nothing about a failed close that Billy tried on its own initiative", async () => {
    const ownerId = await ownerInWarsaw(115_408);
    scriptModel([
      {
        callTool: notesToolName,
        input: {
          op: "close_loop",
          noteIds: ["00000000-0000-4000-8000-000000000000"],
          reason: "done",
          onYourOwnInitiative: true,
        },
      },
      { say: "Good morning." },
    ]);

    await says(115_408, ownerId, "good morning");

    await expectInBothChannels(ownerId, "Good morning.");
  });
});
