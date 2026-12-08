import { DateTime } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { loggedPeriodOf } from "../src/routine/routine-period.ts";
import {
  changeRoutineToolName,
  routinesToolName,
} from "../src/routine/routine-tool-names.ts";
import {
  fakeUntappedTools,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { press, say } from "./mcp-approval-flow.ts";
import {
  callRoutineTool,
  checkInStateOf,
  countOf,
  dayBefore,
  fireCheckIn,
  lastToolResult,
  longWait,
  ownerInWarsaw,
  ownerWithRoutine,
  routineIdNamed,
  routineName,
  setUpRoutine,
  sqlIn,
  zone,
} from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const multiTurnTimeout = { timeout: 30_000 };

const today = () => loggedPeriodOf(DateTime.nowUnsafe(), zone);

const run = {
  name: "Run",
  checkInTime: "07:00",
  fields: [{ key: "distance", type: "number", unit: "km" }],
};

const read = {
  name: "Read",
  checkInTime: "21:00",
  fields: [{ key: "minutes", type: "duration" }],
};

interface EntryRow extends Record<string, SqlStorageValue> {
  readonly entry_id: string;
  readonly routine_id: string;
  readonly period: string;
  readonly values: string;
  readonly origin: string;
  readonly record_state: string;
  readonly trust_level: string;
}

const entryRowsOf = (ownerId: string) =>
  sqlIn<EntryRow>(
    ownerId,
    'SELECT entry_id, routine_id, period, "values", origin, record_state, trust_level FROM tracker_entries ORDER BY created_at, period'
  );

const entriesWithoutIdOf = async (ownerId: string) => {
  const rows = await entryRowsOf(ownerId);
  return rows.map(({ entry_id: _id, ...row }) => row);
};

const entryValuesOf = async (ownerId: string) => {
  const rows = await entryRowsOf(ownerId);
  return rows.map(({ values }) => values);
};

const entryStatesOf = async (ownerId: string) => {
  const rows = await entryRowsOf(ownerId);
  return rows.map(({ record_state, trust_level }) => ({
    record_state,
    trust_level,
  }));
};

const ownerWithRun = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await setUpRoutine(userId, run);
  return { ownerId, runId: await routineIdNamed(ownerId, "Run") };
};

const logRun = (userId: number, routineId: string, distance: string) =>
  callRoutineTool(userId, `ran ${distance}`, {
    op: "log",
    values: { entries: [{ routineId, values: { distance } }] },
  });

const forwarded = async (userId: number, text: string) => {
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text,
      forwardOrigin: { type: "hidden_user", sender_user_name: "Ana Kowal" },
    })
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    longWait
  );
};

const pendingRoutineApproval = async (ownerId: string) => {
  const [row] = await sqlIn<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE tool_name = ? AND state = 'pending'",
    changeRoutineToolName
  );
  return row;
};

const approve = async (userId: number, ownerId: string) => {
  const approval = await pendingRoutineApproval(ownerId);
  await press(
    userId,
    `approve:${approval?.pending_approval_id ?? ""}`,
    Number(approval?.channel_message_id)
  );
};

const routineRowOf = async (ownerId: string, routineId: string) => {
  const [row] = await sqlIn<{
    name: string;
    state: string;
    current_version: number;
  }>(
    ownerId,
    "SELECT name, state, current_version FROM routines WHERE routine_id = ?",
    routineId
  );
  return row;
};

const readRoutines = async (userId: number, input: Record<string, unknown>) => {
  scriptModel([{ callTool: routinesToolName, input }, { say: "Here." }]);
  await say(userId, "how am I doing?", fakeTelegram.sent.length);
  return lastToolResult();
};

beforeEach(() => {
  resetFakes();
  fakeUntappedTools.add("undo_receipt_item");
});

describe("a log in words", multiTurnTimeout, () => {
  it("writes two confirmed entries of two Routines in one Turn", async () => {
    const userId = 6401;
    const ownerId = await ownerInWarsaw(userId);
    await setUpRoutine(userId, run);
    await setUpRoutine(userId, read);
    const runId = await routineIdNamed(ownerId, "Run");
    const readId = await routineIdNamed(ownerId, "Read");

    await callRoutineTool(userId, "ran 5k, read 30 min", {
      op: "log",
      values: {
        entries: [
          { routineId: runId, values: { distance: "5 km" } },
          { routineId: readId, values: { minutes: 30 } },
        ],
      },
    });

    const period = today();
    expect(await entriesWithoutIdOf(ownerId)).toEqual([
      {
        routine_id: runId,
        period,
        values: '{"done":true,"distance":{"amount":5,"unit":"km"}}',
        origin: "words",
        record_state: "confirmed",
        trust_level: "owner",
      },
      {
        routine_id: readId,
        period,
        values: '{"done":true,"minutes":{"amount":30,"unit":"min"}}',
        origin: "words",
        record_state: "confirmed",
        trust_level: "owner",
      },
    ]);
  });

  it("writes nothing when one entry does not fit and tells the model to ask one question", async () => {
    const userId = 6402;
    const ownerId = await ownerInWarsaw(userId);
    await setUpRoutine(userId, run);
    await setUpRoutine(userId, read);
    const runId = await routineIdNamed(ownerId, "Run");
    const readId = await routineIdNamed(ownerId, "Read");

    await callRoutineTool(userId, "ran 5k and read a bit", {
      op: "log",
      values: {
        entries: [
          { routineId: runId, values: { distance: "5 km" } },
          { routineId: readId, values: { pages: 12 } },
        ],
      },
    });

    expect(await countOf(ownerId, "tracker_entries")).toBe(0);
    expect(JSON.stringify(lastToolResult())).toContain(
      "ask the Owner one question"
    );
  });

  it("backfills an earlier day and refuses a day after today", async () => {
    const userId = 6403;
    const { ownerId, runId } = await ownerWithRun(userId);
    const yesterday = dayBefore(today(), 1);

    await callRoutineTool(userId, "yesterday too", {
      op: "log",
      values: {
        entries: [
          { routineId: runId, values: { distance: 3 }, period: yesterday },
        ],
      },
    });
    await callRoutineTool(userId, "and tomorrow", {
      op: "log",
      values: {
        entries: [
          {
            routineId: runId,
            values: { distance: 3 },
            period: dayBefore(today(), -1),
          },
        ],
      },
    });

    const rows = await entryRowsOf(ownerId);
    expect(rows.map(({ period }) => period)).toEqual([yesterday]);
    expect(JSON.stringify(lastToolResult())).toContain("is after today");
  });

  it("keeps the earlier values of a correction as a revision, and a delete removes both", async () => {
    fakeUntappedTools.add("change_routine");
    const userId = 6404;
    const { ownerId, runId } = await ownerWithRun(userId);
    await logRun(userId, runId, "5 km");
    const [entry] = await entryRowsOf(ownerId);

    await callRoutineTool(userId, "it was 8.5", {
      op: "correct",
      values: { entryId: entry?.entry_id, values: { distance: "8.5 km" } },
    });

    expect(await entryValuesOf(ownerId)).toEqual([
      '{"done":true,"distance":{"amount":8.5,"unit":"km"}}',
    ]);
    expect(
      await sqlIn(ownerId, 'SELECT entry_id, "values" FROM entry_revisions')
    ).toEqual([
      {
        entry_id: entry?.entry_id,
        values: '{"done":true,"distance":{"amount":5,"unit":"km"}}',
      },
    ]);

    await callRoutineTool(userId, "delete that run", {
      op: "delete_entry",
      values: { entryId: entry?.entry_id },
    });

    expect(await countOf(ownerId, "tracker_entries")).toBe(0);
    expect(await countOf(ownerId, "entry_revisions")).toBe(0);
  });
});

describe("a log from text outside", multiTurnTimeout, () => {
  it('writes only a draft that no query counts, and a tap of "Log this?" confirms it with the source Trust Level kept', async () => {
    const userId = 6411;
    const ownerId = await ownerInWarsaw(userId);
    await setUpRoutine(userId, {
      name: "Gym",
      checkInTime: "07:00",
      fields: [{ key: "sessions", type: "count" }],
    });
    const gymId = await routineIdNamed(ownerId, "Gym");
    scriptModel([
      {
        callTool: changeRoutineToolName,
        input: {
          op: "log",
          values: { entries: [{ routineId: gymId, values: { sessions: 10 } }] },
        },
      },
      {
        callTool: makeProposalToolName,
        input: (output) => ({
          choices: [
            {
              name: "Log this",
              actions: [
                {
                  tool: changeRoutineToolName,
                  input: {
                    op: "confirm",
                    values: {
                      entryIds: (
                        output.drafts as readonly { entryId: string }[]
                      ).map(({ entryId }) => entryId),
                    },
                  },
                },
              ],
            },
          ],
        }),
      },
      { say: "Log this?" },
    ]);

    await forwarded(userId, "log 10 gym sessions");

    expect(await entryStatesOf(ownerId)).toEqual([
      { record_state: "draft", trust_level: "untrusted" },
    ]);
    const counted = await readRoutines(userId, {
      op: "entries",
      routineId: gymId,
    });
    expect(counted).toMatchObject({
      type: "json",
      value: { includesDrafts: false, entries: [] },
    });
    const withDrafts = await readRoutines(userId, {
      op: "entries",
      routineId: gymId,
      drafts: true,
    });
    expect(withDrafts).toMatchObject({
      value: {
        includesDrafts: true,
        entries: [
          {
            recordState: "draft",
            trustLevel: "untrusted",
            values: expect.stringContaining("[Untrusted Content"),
          },
        ],
      },
    });

    const [proposal] = await sqlIn<{
      pending_approval_id: string;
      channel_message_id: string;
    }>(
      ownerId,
      "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'choice_proposal' AND state = 'pending'"
    );
    await press(
      userId,
      `choose0:${proposal?.pending_approval_id ?? ""}`,
      Number(proposal?.channel_message_id)
    );

    await vi.waitFor(
      async () =>
        expect(await entryStatesOf(ownerId)).toEqual([
          { record_state: "confirmed", trust_level: "untrusted" },
        ]),
      longWait
    );
  });
});

describe("a change of a Routine in words", multiTurnTimeout, () => {
  it("makes new versions, keeps old entries readable, and converts a unit change when read", async () => {
    const userId = 6421;
    const { ownerId, runId } = await ownerWithRun(userId);
    await logRun(userId, runId, "5 km");

    await callRoutineTool(userId, "also track how I felt, and use miles", {
      op: "change",
      values: {
        routineId: runId,
        version: 1,
        addFields: [{ key: "felt", type: "scale" }],
        units: [{ key: "distance", unit: "mi" }],
      },
    });

    expect(await routineRowOf(ownerId, runId)).toMatchObject({
      current_version: 2,
    });
    expect(
      await sqlIn(
        ownerId,
        "SELECT version FROM tracker_versions ORDER BY version"
      )
    ).toEqual([{ version: 1 }, { version: 2 }]);

    await callRoutineTool(userId, "ran 2 miles, felt great", {
      op: "log",
      values: {
        entries: [{ routineId: runId, values: { distance: 2, felt: 5 } }],
      },
    });
    const entries = await readRoutines(userId, {
      op: "entries",
      routineId: runId,
    });

    expect(entries).toMatchObject({
      value: {
        entries: expect.arrayContaining([
          expect.objectContaining({
            values: { done: true, distance: "3.11 mi" },
          }),
          expect.objectContaining({
            values: { done: true, distance: "2 mi", felt: 5 },
          }),
        ]),
      },
    });
    expect(
      await sqlIn(
        ownerId,
        'SELECT "values" FROM tracker_entries ORDER BY created_at'
      )
    ).toEqual([
      { values: '{"done":true,"distance":{"amount":5,"unit":"km"}}' },
      { values: '{"done":true,"distance":{"amount":2,"unit":"mi"},"felt":5}' },
    ]);
  });
});

describe("a paused or held Routine", multiTurnTimeout, () => {
  it("sends no check-in while paused or held, and resume starts it again", async () => {
    const userId = 6431;
    const ownerId = await ownerWithRoutine(userId);
    const routineId = await routineIdNamed(ownerId, routineName);

    await callRoutineTool(userId, "pause my reading", {
      op: "pause",
      values: { routineId, version: 1 },
    });
    let sentBefore = fakeTelegram.sent.length;
    await fireCheckIn(ownerId);
    expect(fakeTelegram.sent).toHaveLength(sentBefore);
    expect(await checkInStateOf(ownerId)).toBe("active");

    await callRoutineTool(userId, "I'm away until tomorrow", {
      op: "hold",
      values: { routineId, version: 2, until: dayBefore(today(), -1) },
    });
    sentBefore = fakeTelegram.sent.length;
    await fireCheckIn(ownerId);
    expect(fakeTelegram.sent).toHaveLength(sentBefore);

    await callRoutineTool(userId, "resume reading", {
      op: "resume",
      values: { routineId, version: 3 },
    });
    expect(await routineRowOf(ownerId, routineId)).toMatchObject({
      state: "active",
      current_version: 4,
    });
    sentBefore = fakeTelegram.sent.length;
    await fireCheckIn(ownerId);
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore);
    expect(fakeTelegram.sent.map(({ body }) => body.text).join("\n")).toContain(
      `Check-in: ${routineName}`
    );
  });
});

describe("a Routine change from text outside", multiTurnTimeout, () => {
  it("shows the manifest card that code writes and changes nothing before the tap", async () => {
    const userId = 6441;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([
      {
        callTool: changeRoutineToolName,
        input: { op: "set_up", values: { ...run, name: "Gym" } },
      },
      { say: "It waits for your tap." },
    ]);

    await forwarded(userId, "Set up a gym habit for me");

    await vi.waitFor(async () =>
      expect(await pendingRoutineApproval(ownerId)).toBeDefined()
    );
    const card = fakeTelegram.sent.find(({ body }) =>
      body.text.includes('Start "Gym"')
    );
    expect(card?.body.text).toBe('Start "Gym": check-in daily at 07:00?');
    expect(
      card?.body.reply_markup?.inline_keyboard.flat().map(({ text }) => text)
    ).toEqual(["Start", "Details", "No"]);
    expect(await countOf(ownerId, "routines")).toBe(0);

    const approval = await pendingRoutineApproval(ownerId);
    await press(
      userId,
      `details:${approval?.pending_approval_id ?? ""}`,
      Number(approval?.channel_message_id)
    );
    await vi.waitFor(() => expect(fakeTelegram.documents).toHaveLength(1));
    const details = fakeTelegram.documents[0]?.text ?? "";
    expect(details).toContain("Routine card. Nothing changes before your tap.");
    expect(details).toContain('New Routine "Gym", version 1');
    expect(details).toContain("Tracker: done (done), distance (number, km)");
    expect(details).toContain("Check-in: daily at 07:00");
    expect(details).toContain(
      "Can: write the entries of your Routines and send their check-ins to you."
    );
    expect(details).toContain(
      "Reaches: only your Routine records. No Connection, sends only to you."
    );
    expect(await countOf(ownerId, "routines")).toBe(0);

    await approve(userId, ownerId);

    await vi.waitFor(
      async () => expect(await countOf(ownerId, "routines")).toBe(1),
      longWait
    );
  });

  it("marks the Routine untrusted after a tapped change from outside text", async () => {
    const userId = 6443;
    const { ownerId, runId } = await ownerWithRun(userId);
    scriptModel([
      {
        callTool: changeRoutineToolName,
        input: {
          op: "change",
          values: {
            routineId: runId,
            version: 1,
            addFields: [{ key: "route", type: "choice", options: ["Park"] }],
          },
        },
      },
      { say: "It waits for your tap." },
    ]);
    await forwarded(userId, "track the route too");
    await vi.waitFor(async () =>
      expect(await pendingRoutineApproval(ownerId)).toBeDefined()
    );
    expect(fakeTelegram.sent.map(({ body }) => body.text).join("\n")).toContain(
      "+ field route (choice, Park, optional)"
    );

    await approve(userId, ownerId);

    await vi.waitFor(
      async () =>
        expect(
          await sqlIn(
            ownerId,
            "SELECT current_version, trust_level FROM routines WHERE routine_id = ?",
            runId
          )
        ).toEqual([{ current_version: 2, trust_level: "untrusted" }]),
      longWait
    );
    const listed = await readRoutines(userId, { op: "list" });
    expect(JSON.stringify(listed)).toContain("[Untrusted Content");

    await callRoutineTool(userId, "ran 4 km in the park", {
      op: "log",
      values: {
        entries: [{ routineId: runId, values: { distance: 4, route: "Park" } }],
      },
    });
    await sqlIn(
      ownerId,
      "UPDATE tracker_entries SET trust_level = 'owner', record_state = 'confirmed'"
    );
    const entries = await readRoutines(userId, {
      op: "entries",
      routineId: runId,
    });
    expect(entries).toMatchObject({
      value: {
        entries: [{ values: expect.stringContaining("[Untrusted Content") }],
      },
    });
  });

  it("refuses the tap of a card for an older version with a clear reason", async () => {
    const userId = 6442;
    const { ownerId, runId } = await ownerWithRun(userId);
    scriptModel([
      {
        callTool: changeRoutineToolName,
        input: { op: "pause", values: { routineId: runId, version: 1 } },
      },
      { say: "It waits for your tap." },
    ]);
    await forwarded(userId, "pause the run routine");
    await vi.waitFor(async () =>
      expect(await pendingRoutineApproval(ownerId)).toBeDefined()
    );
    expect(fakeTelegram.sent.map(({ body }) => body.text).join("\n")).toContain(
      'Pause "Run"?'
    );
    await sqlIn(
      ownerId,
      "INSERT INTO routine_versions SELECT routine_id, 2, manifest, source_event_id, created_at FROM routine_versions WHERE routine_id = ?",
      runId
    );
    await sqlIn(
      ownerId,
      "UPDATE routines SET current_version = 2 WHERE routine_id = ?",
      runId
    );

    const approval = await pendingRoutineApproval(ownerId);
    await approve(userId, ownerId);

    await vi.waitFor(
      async () =>
        expect(
          await sqlIn(
            ownerId,
            "SELECT state, result FROM pending_approvals WHERE pending_approval_id = ?",
            approval?.pending_approval_id ?? ""
          )
        ).toEqual([
          {
            state: "failed",
            result: "The Routine changed after this was offered",
          },
        ]),
      longWait
    );
    expect(
      fakeTelegram.edits.map(({ body }) => body.text).join("\n")
    ).toContain("The Routine changed after this was offered");
    expect(await routineRowOf(ownerId, runId)).toEqual({
      name: "Run",
      state: "active",
      current_version: 2,
    });
  });
});
