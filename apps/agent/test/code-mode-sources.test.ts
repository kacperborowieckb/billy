import { beforeEach, describe, expect, it } from "vitest";

import { runScriptToolName } from "../src/code-mode/script-api.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { tapApprove } from "./forget-test-agent.ts";
import { say } from "./mcp-approval-flow.ts";
import { lastToolResult, ownerInWarsaw, sqlIn } from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 30_000 };

interface SeededReceipt {
  readonly fileId: string;
  readonly receivedAt: string;
  readonly text: string;
}

const receipts: readonly SeededReceipt[] = [
  {
    fileId: "receipt-october",
    receivedAt: "2026-10-28T15:00:00.000Z",
    text: "BIEDRONKA\nPARAGON FISKALNY\nMleko 3,49\nSUMA PLN 33,10",
  },
  {
    fileId: "receipt-biedronka",
    receivedAt: "2026-11-03T15:00:00.000Z",
    text: "BIEDRONKA\nPARAGON FISKALNY\nChleb 4,99\nSer 12,46\nSUMA PLN 87,45",
  },
  {
    fileId: "receipt-lidl",
    receivedAt: "2026-11-12T15:00:00.000Z",
    text: "LIDL\nPARAGON FISKALNY\nWarzywa 22,10\nMięso 120,00\nSUMA PLN 142,10",
  },
  {
    fileId: "receipt-orlen",
    receivedAt: "2026-11-15T15:00:00.000Z",
    text: "ORLEN\nPARAGON FISKALNY\nPaliwo PB95 250,00\nSUMA PLN 250,00",
  },
  {
    fileId: "receipt-carrefour",
    receivedAt: "2026-11-20T15:00:00.000Z",
    text: "CARREFOUR\nPARAGON FISKALNY\nOwoce 54,99\nSUMA PLN 54,99",
  },
];

const insertReceipts = (ownerId: string) =>
  sqlIn(
    ownerId,
    `INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, name, source_event_id, channel, origin, trust_level, version, extract_state, extract, created_at) VALUES ${receipts.map(() => "(?, ?, 'photo', 'image/jpeg', 100, ?, ?, 'telegram', 'owner_sent', 'untrusted', 1, 'done', ?, ?)").join(", ")}`,
    ...receipts.flatMap(({ fileId, receivedAt, text }) => [
      fileId,
      ownerId,
      `${fileId}.jpg`,
      `event-${fileId}`,
      text,
      receivedAt,
    ])
  );

const novemberGroceriesScript = `
async function run(api) {
  const shops = ["biedronka", "lidl", "carrefour"];
  const receipts = await api.fileExtracts({ from: "2026-11-01", to: "2026-11-30", search: "paragon fiskalny" });
  const groceries = receipts.filter((receipt) => shops.some((shop) => receipt.text.toLowerCase().includes(shop)));
  const totals = groceries.map((receipt) => {
    const match = receipt.text.match(/SUMA PLN\\s+(\\d+),(\\d{2})/);
    return match ? Number(match[1]) * 100 + Number(match[2]) : 0;
  });
  return { values: { groceriesPln: totals.reduce((sum, cents) => sum + cents, 0) / 100, receipts: groceries.length } };
}`;

const runScriptCall = (sources: Record<string, unknown>, script: string) => ({
  callTool: runScriptToolName,
  input: { sources, script },
});

const ask = async (
  userId: number,
  question: string,
  steps: Parameters<typeof scriptModel>[0]
) => {
  scriptModel(steps);
  await say(userId, question, fakeTelegram.sent.length);
};

const traceRecordsOf = async (ownerId: string) => {
  const rows = await sqlIn<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces ORDER BY sequence"
  );
  return rows.map(({ record }) => record);
};

const lastTraceRecordOf = async (ownerId: string) => {
  const records = await traceRecordsOf(ownerId);
  return records.at(-1) ?? "";
};

const storedTextOf = async (ownerId: string) => {
  const conversation = await sqlIn<{ message: string }>(
    ownerId,
    "SELECT message FROM conversation_messages"
  );
  return [
    ...conversation.map(({ message }) => message),
    ...(await traceRecordsOf(ownerId)),
  ].join("\n");
};

const approveForgetPreview = async (userId: number, ownerId: string) => {
  const [preview] = await sqlIn<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
  );
  const sentBefore = fakeTelegram.sent.length;
  await tapApprove(userId, {
    pendingApprovalId: preview?.pending_approval_id ?? "",
    messageId: Number(preview?.channel_message_id),
  });
  await expect
    .poll(() => fakeTelegram.sent.length, { timeout: 10_000 })
    .toBeGreaterThan(sentBefore);
};

const noteIdOf = async (ownerId: string, text: string) => {
  const [row] = await sqlIn<{ note_id: string }>(
    ownerId,
    "SELECT note_id FROM notes WHERE text = ?",
    text
  );
  return row?.note_id ?? "";
};

const captureTwoNotes = (userId: number) =>
  ask(userId, "note these: dentist on Tuesday, and buy dental floss", [
    { callTool: captureNoteToolName, input: { text: "Dentist on Tuesday" } },
    { callTool: captureNoteToolName, input: { text: "Buy Dental floss" } },
    { say: "Noted both." },
  ]);

beforeEach(() => {
  resetFakes();
});

describe("a Script over File extracts", multiTurnTimeout, () => {
  it("sums November groceries from receipts with comma decimals, marks the run untrusted, and makes the next change of the Turn wait for the Owner", async () => {
    const userId = 7451;
    const ownerId = await ownerInWarsaw(userId);
    await insertReceipts(ownerId);

    await ask(userId, "how much did I spend on groceries in November?", [
      runScriptCall({ fileExtracts: true }, novemberGroceriesScript),
      { callTool: captureNoteToolName, input: { text: "Groceries 284,54" } },
      { say: "284.54 PLN." },
    ]);

    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt).toContain("[Untrusted Content:");
    expect(prompt).toContain(
      "[Text of a File that other people may have written]"
    );
    expect(prompt).toContain('\\"groceriesPln\\":284.54');
    expect(prompt).toContain('\\"receipts\\":3');
    expect(await sqlIn(ownerId, "SELECT * FROM notes")).toStrictEqual([]);
    expect(
      await sqlIn(ownerId, "SELECT trust_level FROM pending_approvals")
    ).toStrictEqual([{ trust_level: "untrusted" }]);
    const reads = await sqlIn<{ file_id: string }>(
      ownerId,
      "SELECT file_id FROM file_text_reads ORDER BY file_id"
    );
    expect(reads.map(({ file_id }) => file_id)).toStrictEqual(
      receipts.map(({ fileId }) => fileId).toSorted()
    );
    const lastRecord = await lastTraceRecordOf(ownerId);
    expect(lastRecord).toContain('"trustLevel":"untrusted"');
    expect(lastRecord).toContain("receipt-lidl");
    expect(lastRecord).toContain(
      '"trustLevelChange":{"trustLevel":"untrusted"'
    );
    expect(lastRecord).not.toContain("Mięso 120,00");
  });

  it("is forgotten with the File: the stored call and the Trace no longer hold it", async () => {
    const userId = 7452;
    const ownerId = await ownerInWarsaw(userId);
    await insertReceipts(ownerId);
    await ask(userId, "how much did I spend on groceries in November?", [
      runScriptCall({ fileExtracts: true }, novemberGroceriesScript),
      { say: "284.54 PLN." },
    ]);
    expect(await storedTextOf(ownerId)).toContain("groceriesPln");

    await ask(userId, "forget the Lidl receipt", [
      {
        callTool: forgetPreviewToolName,
        input: { noteIds: [], profileEntryIds: [], fileIds: ["receipt-lidl"] },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await approveForgetPreview(userId, ownerId);

    const stored = await storedTextOf(ownerId);
    expect(stored).not.toContain("receipt-lidl");
    expect(stored).not.toContain("groceriesPln");
    expect(await sqlIn(ownerId, "SELECT file_id FROM files")).toHaveLength(
      receipts.length - 1
    );
  });
});

describe("a Script over Notes and the Journal", multiTurnTimeout, () => {
  it("searches Notes by whole words, counts Journal Entries, and leaves the Turn trusted", async () => {
    const userId = 7453;
    const ownerId = await ownerInWarsaw(userId);
    await captureTwoNotes(userId);

    await ask(
      userId,
      "which notes are about the dentist, and how many notes did I add?",
      [
        runScriptCall(
          { notes: true, journal: {} },
          `async function run(api) {
  const dentist = await api.notes({ search: "dentist" });
  const captured = await api.journal({ kinds: ["NoteCaptured"] });
  return { values: { dentistNotes: dentist.map((note) => note.text), notesAdded: captured.length, fields: captured.map((entry) => Object.keys(entry.fields).toSorted()) } };
}`
        ),
        {
          callTool: captureNoteToolName,
          input: { text: "Dentist note count" },
        },
        { say: "One dentist note; you added 2 notes." },
      ]
    );

    const toolResults = (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
      .flatMap((message) => (message.role === "tool" ? message.content : []))
      .filter((part) => part.type === "tool-result");
    const scriptResult = toolResults.find(
      ({ toolName }) => toolName === runScriptToolName
    );
    expect(scriptResult?.output).toStrictEqual({
      type: "json",
      value: {
        trackerIds: [],
        values: {
          dentistNotes: ["Dentist on Tuesday"],
          notesAdded: 2,
          fields: [
            ["eventId", "noteId"],
            ["eventId", "noteId"],
          ],
        },
        next: expect.any(String),
      },
    });
    expect(JSON.stringify(scriptResult)).not.toContain("[Untrusted Content:");
    expect(
      await sqlIn(
        ownerId,
        "SELECT text FROM notes WHERE text = 'Dentist note count'"
      )
    ).toHaveLength(1);
    expect(
      await sqlIn(ownerId, "SELECT * FROM pending_approvals")
    ).toStrictEqual([]);
    const lastRecord = await lastTraceRecordOf(ownerId);
    expect(lastRecord).toContain('"trustLevel":"owner"');
    expect(lastRecord).toContain(await noteIdOf(ownerId, "Buy Dental floss"));
    expect(lastRecord).not.toContain("Buy Dental floss");
  });

  it("marks a run untrusted when it read an untrusted Note", async () => {
    const userId = 7454;
    const ownerId = await ownerInWarsaw(userId);
    await captureTwoNotes(userId);
    await sqlIn(
      ownerId,
      "UPDATE notes SET trust_level = 'untrusted' WHERE text = 'Buy Dental floss'"
    );

    await ask(userId, "how many notes do I have?", [
      runScriptCall(
        { notes: true },
        "async function run(api) { return { values: (await api.notes()).length }; }"
      ),
      { say: "Two." },
    ]);

    expect(JSON.stringify(lastToolResult())).toContain("[Untrusted Content:");
    expect(JSON.stringify(lastToolResult())).not.toContain(
      "[Text of a File that other people may have written]"
    );
  });

  it("refuses a source that the Script did not declare", async () => {
    const userId = 7455;
    await ownerInWarsaw(userId);

    await ask(userId, "count something", [
      runScriptCall(
        { notes: true },
        "async function run(api) { return { values: (await api.fileExtracts()).length }; }"
      ),
      { say: "I could not." },
    ]);

    expect(lastToolResult()).toMatchObject({
      type: "error-text",
      value: expect.stringContaining(
        "fileExtracts is not in the declared sources"
      ),
    });
  });

  it("is forgotten with the Note also in the Intents of the Turn that read it", async () => {
    const userId = 7458;
    const ownerId = await ownerInWarsaw(userId);
    await captureTwoNotes(userId);
    const flossId = await noteIdOf(ownerId, "Buy Dental floss");
    await ask(userId, "remind me of my shopping notes", [
      runScriptCall(
        { notes: true },
        `async function run(api) { const notes = await api.notes({ search: "buy" }); return { values: notes.length, intents: notes.map((note) => ({ tool: "capture_note", input: { text: "Again: " + note.text } })) }; }`
      ),
      { say: "Kept." },
    ]);
    const intentRun = await storedTextOf(ownerId);
    expect(intentRun).toContain(
      '"toolName":"capture_note","input":{"text":"Again: Buy Dental floss"}'
    );
    expect(intentRun).toContain('"outcome":"ran"');

    await ask(userId, "forget the floss note", [
      {
        callTool: forgetPreviewToolName,
        input: { noteIds: [flossId], profileEntryIds: [], routineIds: [] },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await approveForgetPreview(userId, ownerId);

    const stored = await storedTextOf(ownerId);
    expect(stored).not.toContain(flossId);
    expect(stored).not.toContain("Buy Dental floss");
  });

  it("records the Notes that a failed run got, and no other Note", async () => {
    const userId = 7457;
    const ownerId = await ownerInWarsaw(userId);
    await captureTwoNotes(userId);
    await ask(userId, "when is the dentist?", [
      runScriptCall(
        { notes: true },
        `async function run(api) { const [note] = await api.notes({ search: "dentist" }); throw new Error(note.text); }`
      ),
      { say: "I could not compute it." },
    ]);
    const readIds = await sqlIn<{ record_id: string }>(
      ownerId,
      "SELECT record_id FROM script_run_reads"
    );

    expect(readIds).toStrictEqual([
      { record_id: await noteIdOf(ownerId, "Dentist on Tuesday") },
    ]);
  });

  it("is forgotten with the Note: the Turn that read it keeps no copy", async () => {
    const userId = 7456;
    const ownerId = await ownerInWarsaw(userId);
    await captureTwoNotes(userId);
    const flossId = await noteIdOf(ownerId, "Buy Dental floss");
    await ask(userId, "what is on my shopping notes?", [
      runScriptCall(
        { notes: true },
        `async function run(api) { return { values: (await api.notes({ search: "buy" })).map((note) => note.text) }; }`
      ),
      { say: "Dental floss." },
    ]);
    expect(await storedTextOf(ownerId)).toContain(flossId);
    const [run] = await sqlIn<{ event_id: string }>(
      ownerId,
      "SELECT event_id FROM turn_traces WHERE record LIKE '%scriptRun%'"
    );
    const runConversation = await sqlIn<{ message: string }>(
      ownerId,
      "SELECT message FROM conversation_messages WHERE event_id = ?",
      run?.event_id ?? ""
    );
    const runText = runConversation.map(({ message }) => message).join("\n");
    expect(runText).toContain("Buy Dental floss");
    expect(runText).not.toContain(flossId);
    expect(
      await sqlIn(
        ownerId,
        "SELECT event_id FROM script_run_reads WHERE record_id = ?",
        flossId
      )
    ).toStrictEqual([{ event_id: run?.event_id }]);
    expect(
      await sqlIn(
        ownerId,
        "SELECT * FROM script_run_reads WHERE record_id = ?",
        await noteIdOf(ownerId, "Dentist on Tuesday")
      )
    ).toStrictEqual([]);

    await ask(userId, "forget the floss note", [
      {
        callTool: forgetPreviewToolName,
        input: { noteIds: [flossId], profileEntryIds: [], routineIds: [] },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await approveForgetPreview(userId, ownerId);

    const stored = await storedTextOf(ownerId);
    expect(stored).not.toContain(flossId);
    expect(stored).not.toContain("Buy Dental floss");
    expect(
      await sqlIn(
        ownerId,
        "SELECT * FROM script_run_reads WHERE record_id = ?",
        flossId
      )
    ).toStrictEqual([]);
  });
});
