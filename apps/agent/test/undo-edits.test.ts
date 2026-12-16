import { beforeEach, describe, expect, it } from "vitest";

import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { receiptItemIdOf } from "../src/receipt/change-undos.ts";
import {
  changedSinceMessage,
  undoReceiptItemToolName,
} from "../src/receipt/undo-receipt-item-tool.ts";
import { changeScheduleToolName } from "../src/schedule/change-schedule-tool.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeUntappedTools,
  fakeModel,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedToolCall } from "./fakes.ts";
import {
  ownerInWarsaw,
  seededReminderText,
  seedNoteAndReminder,
} from "./owner-with-data.ts";
import { sqlIn } from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const idleInbox = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await sqlIn(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

const run = async (userId: number, ownerId: string, call: ScriptedToolCall) => {
  scriptModel([{ callTools: [call] }, { say: "Done." }]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "do it: I have a dog" })
  );
  await idleInbox(ownerId);
};

const undo = async (userId: number, ownerId: string, position = 0) => {
  const rows = await sqlIn<{ sequence: number }>(
    ownerId,
    "SELECT sequence FROM receipt_undos ORDER BY sequence"
  );
  const itemId = receiptItemIdOf(rows[position]?.sequence ?? 0);
  await run(userId, ownerId, {
    tool: undoReceiptItemToolName,
    input: { itemId },
  });
};

const lastPromptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const schedulesOf = (ownerId: string) =>
  sqlIn(
    ownerId,
    "SELECT schedule_id, action, text, prompt_origin, next_due_at, recurrence, recurrence_time_zone, state FROM schedules WHERE action != 'night_review' ORDER BY schedule_id"
  );

const factsOf = (ownerId: string) =>
  sqlIn(
    ownerId,
    "SELECT entry_id, kind, source, text, source_event_id, added_at FROM profile_entries ORDER BY entry_id"
  );

const timeZoneOf = (ownerId: string) =>
  sqlIn(
    ownerId,
    "SELECT value, source FROM owner_preferences WHERE key = 'time_zone'"
  );

const editTo = (scheduleId: string, text: string): ScriptedToolCall => ({
  tool: changeScheduleToolName,
  input: {
    scheduleId,
    action: { _tag: "SendText", text },
    repeat: { _tag: "Daily", time: "09:00" },
  },
});

const moveTo = (timeZone: string): ScriptedToolCall => ({
  tool: settingsToolName,
  input: { op: "time_zone", timeZone },
});

const addFact: ScriptedToolCall = {
  tool: updateProfileToolName,
  input: { action: "add", kind: "fact", text: "I have a dog" },
};

const removeFact = (entryId: string): ScriptedToolCall => ({
  tool: updateProfileToolName,
  input: { action: "remove", entryId },
});

const entryIdOf = async (ownerId: string) => {
  const [row] = await sqlIn<{ entry_id: string }>(
    ownerId,
    "SELECT entry_id FROM profile_entries"
  );
  return row?.entry_id ?? "";
};

const seeded = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  const { scheduleId } = await seedNoteAndReminder(ownerId);
  return { ownerId, scheduleId };
};

const withRepeating = async (userId: number) => {
  const owner = await seeded(userId);
  await run(userId, owner.ownerId, {
    tool: setScheduleToolName,
    input: {
      action: { _tag: "SendText", text: "Stretch" },
      repeat: { _tag: "Daily", time: "07:00" },
    },
  });
  await sqlIn(owner.ownerId, "DELETE FROM receipt_undos");
  return owner;
};

const repeatingOf = (ownerId: string) =>
  sqlIn(
    ownerId,
    "SELECT next_due_at, recurrence_time_zone FROM schedules WHERE action != 'night_review' AND text = 'Stretch'"
  );

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeUntappedTools.add("undo_receipt_item");
});

describe("the undo of a Schedule edit", { timeout: 60_000 }, () => {
  it("puts back the Action, the time, and the repeat rule", async () => {
    const { ownerId, scheduleId } = await seeded(9500);
    const before = await schedulesOf(ownerId);
    await run(9500, ownerId, editTo(scheduleId, "New words"));
    expect(await schedulesOf(ownerId)).not.toEqual(before);

    await undo(9500, ownerId);

    expect(await schedulesOf(ownerId)).toEqual(before);
  });

  it("stores no inverse for an edit that changes nothing", async () => {
    const { ownerId, scheduleId } = await seeded(9502);

    await run(9502, ownerId, {
      tool: changeScheduleToolName,
      input: {
        scheduleId,
        action: { _tag: "SendText", text: seededReminderText },
      },
    });

    expect(await sqlIn(ownerId, "SELECT * FROM receipt_undos")).toEqual([]);
  });

  it("changes nothing after a later edit", async () => {
    const { ownerId, scheduleId } = await seeded(9501);
    await run(9501, ownerId, editTo(scheduleId, "First"));
    await run(9501, ownerId, editTo(scheduleId, "Second"));
    const after = await schedulesOf(ownerId);

    await undo(9501, ownerId);

    expect(lastPromptText()).toContain(changedSinceMessage);
    expect(await schedulesOf(ownerId)).toEqual(after);
  });
});

describe("the undo of a time zone change", { timeout: 60_000 }, () => {
  it("puts back the zone and the repeating Schedules", async () => {
    const { ownerId } = await withRepeating(9510);
    const zone = await timeZoneOf(ownerId);
    const repeating = await repeatingOf(ownerId);
    await run(9510, ownerId, moveTo("America/New_York"));

    await undo(9510, ownerId);

    expect(await timeZoneOf(ownerId)).toEqual(zone);
    expect(await repeatingOf(ownerId)).toEqual(repeating);
  });

  it("keeps the held due time of a moved Schedule", async () => {
    const { ownerId } = await withRepeating(9512);
    await run(9512, ownerId, moveTo("America/New_York"));
    const held = "2099-06-01T05:00:00.000Z";
    await sqlIn(
      ownerId,
      `UPDATE schedules SET next_due_at = '${held}', changed_at = '2099-01-01T00:00:00.000Z' WHERE text = 'Stretch'`
    );

    await undo(9512, ownerId);

    expect(await repeatingOf(ownerId)).toEqual([
      { next_due_at: held, recurrence_time_zone: "Europe/Warsaw" },
    ]);
  });

  it("changes nothing after a later change of the zone", async () => {
    const { ownerId } = await withRepeating(9511);
    await run(9511, ownerId, moveTo("America/New_York"));
    await run(9511, ownerId, moveTo("Asia/Tokyo"));
    const zone = await timeZoneOf(ownerId);
    const repeating = await repeatingOf(ownerId);

    await undo(9511, ownerId);

    expect(lastPromptText()).toContain(changedSinceMessage);
    expect(await timeZoneOf(ownerId)).toEqual(zone);
    expect(await repeatingOf(ownerId)).toEqual(repeating);
  });
});

describe("the undo of a Profile fact", { timeout: 60_000 }, () => {
  it("removes an added fact", async () => {
    const { ownerId } = await seeded(9520);
    await run(9520, ownerId, addFact);

    await undo(9520, ownerId);

    expect(await factsOf(ownerId)).toEqual([]);
  });

  it("puts a removed fact back", async () => {
    const { ownerId } = await seeded(9521);
    await run(9521, ownerId, addFact);
    const before = await factsOf(ownerId);
    await run(9521, ownerId, removeFact(await entryIdOf(ownerId)));

    await undo(9521, ownerId, 1);

    expect(await factsOf(ownerId)).toEqual(before);
  });

  it("changes nothing when the added fact is already removed", async () => {
    const { ownerId } = await seeded(9522);
    await run(9522, ownerId, addFact);
    await run(9522, ownerId, removeFact(await entryIdOf(ownerId)));

    await undo(9522, ownerId);

    expect(lastPromptText()).toContain(changedSinceMessage);
    expect(await factsOf(ownerId)).toEqual([]);
  });

  it("changes nothing when the removed fact was added again", async () => {
    const { ownerId } = await seeded(9523);
    await run(9523, ownerId, addFact);
    await run(9523, ownerId, removeFact(await entryIdOf(ownerId)));
    await run(9523, ownerId, addFact);
    const after = await factsOf(ownerId);

    await undo(9523, ownerId, 1);

    expect(lastPromptText()).toContain(changedSinceMessage);
    expect(await factsOf(ownerId)).toEqual(after);
  });
});
