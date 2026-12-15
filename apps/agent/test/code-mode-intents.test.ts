import { beforeEach, describe, expect, it, vi } from "vitest";

import { runScriptToolName } from "../src/code-mode/script-api.ts";
import {
  scriptIntentRefusal,
  scriptCallIdOfIntent,
} from "../src/code-mode/script-intents.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { toolNotInTurnReason } from "../src/model-gateway/call-runner.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { rowsOf } from "./device-client.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  approvalsOf,
  mcpCallOf,
  ownerWithConnection,
  press,
  pressApprove,
  say,
} from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { lastToolResult, sqlIn } from "./routine-flow.ts";
import { pressUpdate, telegramWebhook } from "./telegram-requests.ts";

const multiTurnTimeout = { timeout: 60_000 };

const anna = "anna@example.com";

const bob = "bob@example.com";

interface ScriptedCall {
  readonly callTool: string;
  readonly input: Record<string, unknown>;
}

const intentOf = ({ callTool, input }: ScriptedCall) => ({
  tool: callTool,
  input,
});

const scriptReturning = (intents: readonly unknown[]) =>
  `async function run(api) { return { values: { asked: ${intents.length} }, intents: ${JSON.stringify(intents)} }; }`;

const runScriptWith = (
  intents: readonly unknown[],
  sources: Record<string, unknown> = {}
) => ({
  callTool: runScriptToolName,
  input: { sources, script: scriptReturning(intents) },
});

const sendTo = (to: string, text: string) =>
  mcpCallOf(testMcpCatalogId, "send_message", { to, text });

const noteOf = (text: string) => ({
  callTool: captureNoteToolName,
  input: { text },
});

const waitFor = <Value>(check: () => Value | Promise<Value>) =>
  vi.waitFor(check, { timeout: 10_000 });

const ask = async (
  userId: number,
  text: string,
  steps: Parameters<typeof scriptModel>[0]
) => {
  scriptModel(steps);
  const sentBefore = fakeTelegram.sent.length;
  await say(userId, text, sentBefore);
  await waitFor(() =>
    expect(
      fakeTelegram.sent
        .slice(sentBefore)
        .some(({ body }) => body.text?.includes("Answered.") === true)
    ).toBe(true)
  );
  return fakeTelegram.sent.findLast(({ body }) =>
    body.text?.includes("Answered.")
  )?.body;
};

const askAsModel = (userId: number, text: string, call: ScriptedCall) =>
  ask(userId, text, [call, { say: "Answered." }]);

const askAsIntent = (userId: number, text: string, call: ScriptedCall) =>
  ask(userId, text, [runScriptWith([intentOf(call)]), { say: "Answered." }]);

const intentResultsOf = (result: unknown) =>
  (result as { readonly value: { readonly intents: unknown[] } }).value.intents;

const cardFieldsOf = (row: ApprovalRow | undefined) => {
  const {
    pending_approval_id: _id,
    position: _position,
    turn_event_id: _turn,
    tool_call_id: _call,
    created_at: _created,
    expires_at: _expires,
    remind_at: _remind,
    channel_message_id: _message,
    copy_message_ids: _copies,
    origin: _origin,
    ...fields
  } = (row ?? {}) as Record<string, unknown>;
  return fields;
};

interface OutboxRow extends Record<string, SqlStorageValue> {
  readonly send_id: number;
}

const outboxOf = (ownerId: string) =>
  rowsOf<OutboxRow>(ownerId, "SELECT * FROM outbox_sends ORDER BY send_id");

const outboxFieldsOf = (row: OutboxRow | undefined) => {
  const {
    send_id: _id,
    event_id: _event,
    tool_call_id: _call,
    queued_at: _queued,
    send_at: _sendAt,
    ...fields
  } = (row ?? {}) as Record<string, unknown>;
  return fields;
};

const sentMessages = () =>
  fakeMcpServer.calls.filter(({ tool }) => tool === "send_message");

const notesOf = async (ownerId: string) => {
  const rows = await sqlIn<{ text: string }>(
    ownerId,
    "SELECT text FROM notes ORDER BY text"
  );
  return rows.map(({ text }) => text);
};

const copyTrustOf = (ownerId: string) =>
  sqlIn(ownerId, "SELECT trust_level FROM notes WHERE text = 'Dentist copy'");

const ownerWithGrant = async (userId: number) => {
  const ownerId = await ownerWithConnection(userId);
  await ask(userId, "message anna hi", [
    sendTo(anna, "hi"),
    { say: "Answered." },
  ]);
  const [approval] = await approvalsOf(ownerId);
  scriptModel([{ say: "Sent." }]);
  await press(
    userId,
    `always:${approval?.pending_approval_id}`,
    Number(approval?.channel_message_id)
  );
  await waitFor(() => expect(sentMessages()).toHaveLength(1));
  await waitFor(() =>
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain("Sent.")
  );
  return ownerId;
};

const undoDataOf = (body: { readonly reply_markup?: unknown } | undefined) =>
  /"callback_data":"(?<data>undo:[^"]+)"/u.exec(
    JSON.stringify(body?.reply_markup)
  )?.groups?.["data"];

const lastTraceRecordOf = async (ownerId: string) => {
  const rows = await sqlIn<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces ORDER BY sequence"
  );
  return rows.at(-1)?.record ?? "";
};

beforeEach(() => {
  resetFakes();
});

describe("Script Intents through the Call Runner", multiTurnTimeout, () => {
  it("runs an undoable change from an Intent with the same Receipt as the model call, and Undo removes it", async () => {
    const note = noteOf("Call the bank");
    const modelOwner = await ownerWithConnection(7461);
    const modelReply = await askAsModel(7461, "write one thing down", note);
    const intentOwner = await ownerWithConnection(7462);
    const intentReply = await askAsIntent(7462, "write one thing down", note);

    expect(await notesOf(intentOwner)).toStrictEqual(["Call the bank"]);
    expect(await notesOf(modelOwner)).toStrictEqual(["Call the bank"]);
    expect(intentReply?.text).toBe(modelReply?.text);
    expect(intentReply?.text).toContain("Call the bank");
    expect(intentResultsOf(lastToolResult())).toMatchObject([
      { tool: captureNoteToolName, outcome: "ran" },
    ]);
    const undoData = undoDataOf(intentReply);
    expect(undoData).toBeDefined();
    expect(undoDataOf(modelReply)).toBeDefined();

    const messageIndex = fakeTelegram.sent.findLastIndex(({ body }) =>
      body.text?.includes("Answered.")
    );
    await telegramWebhook(
      pressUpdate({
        fromUserId: 7462,
        data: undoData ?? "",
        messageId: fakeTelegramMessageIdAt(messageIndex),
      })
    );
    await waitFor(async () =>
      expect(await notesOf(intentOwner)).toStrictEqual([])
    );
  });

  it("runs an Intent of a Script from before the settings tool as the call of settings", async () => {
    const ownerId = await ownerWithConnection(7499);

    await askAsIntent(7499, "quiet from 22:30 to 8:15", {
      callTool: "quiet_hours",
      input: { start: "22:30", end: "08:15" },
    });

    expect(intentResultsOf(lastToolResult())).toMatchObject([
      { tool: "settings", outcome: "ran" },
    ]);
    expect(
      await sqlIn(
        ownerId,
        "SELECT value FROM owner_preferences WHERE key = 'quiet_hours'"
      )
    ).toEqual([{ value: '{"start":"22:30","end":"08:15"}' }]);
  });

  it("makes the same card for a Lasting Intent as for the model call, runs nothing before the tap, and runs it after the tap", async () => {
    const send = sendTo(anna, "see you at eight");
    const modelOwner = await ownerWithConnection(7463);
    await askAsModel(7463, "tell anna see you at eight", send);
    const intentOwner = await ownerWithConnection(7464);
    await askAsIntent(7464, "tell anna see you at eight", send);

    expect(sentMessages()).toStrictEqual([]);
    const [modelCard] = await approvalsOf(modelOwner);
    const [intentCard] = await waitFor(async () => {
      const rows = await approvalsOf(intentOwner);
      expect(rows.map(({ state }) => state)).toStrictEqual(["pending"]);
      return rows;
    });
    expect(cardFieldsOf(intentCard)).toStrictEqual(cardFieldsOf(modelCard));
    expect(intentResultsOf(lastToolResult())).toMatchObject([
      {
        tool: send.callTool,
        outcome: "waits_for_owner",
        pendingApprovalId: intentCard?.pending_approval_id,
      },
    ]);

    scriptModel([{ say: "Sent." }]);
    await pressApprove(7464, intentCard as ApprovalRow);
    await waitFor(() => expect(sentMessages()).toHaveLength(1));
    expect(sentMessages()[0]?.arguments).toMatchObject({
      to: anna,
      text: "see you at eight",
    });
  });

  it("lets a Grant cover an Intent only as it covers the same model call", async () => {
    const userId = 7465;
    const ownerId = await ownerWithGrant(userId);
    const covered = sendTo(anna, "see you at eight");
    await askAsModel(userId, "tell anna see you at eight", covered);
    await askAsIntent(userId, "tell anna see you at eight", covered);

    const [modelSend, intentSend] = await outboxOf(ownerId);
    expect(intentSend).toBeDefined();
    expect(outboxFieldsOf(intentSend)).toStrictEqual(outboxFieldsOf(modelSend));
    expect(intentResultsOf(lastToolResult())).toMatchObject([
      { outcome: "ran" },
    ]);

    const notCovered = sendTo(bob, "see you at eight");
    await askAsModel(userId, "tell bob see you at eight", notCovered);
    await askAsIntent(userId, "tell bob see you at eight", notCovered);

    expect(await outboxOf(ownerId)).toHaveLength(2);
    const approvals = await approvalsOf(ownerId);
    const cards = approvals.slice(-2);
    expect(cards.map(({ state }) => state)).toStrictEqual([
      "pending",
      "pending",
    ]);
    expect(cardFieldsOf(cards[1])).toStrictEqual(cardFieldsOf(cards[0]));
  });

  it("refuses an Intent for a tool that the Turn kind does not have, and one for run_script", async () => {
    const ownerId = await ownerWithConnection(7466);
    await ask(7466, "do the impossible", [
      runScriptWith([
        { tool: "send_email", input: { to: anna } },
        { tool: runScriptToolName, input: { sources: {}, script: "x" } },
      ]),
      { say: "Answered." },
    ]);

    expect(intentResultsOf(lastToolResult())).toStrictEqual([
      { tool: "send_email", outcome: "refused", reason: toolNotInTurnReason },
      {
        tool: runScriptToolName,
        outcome: "refused",
        reason: scriptIntentRefusal,
      },
    ]);
    const stored = JSON.stringify(
      await sqlIn(ownerId, "SELECT message FROM conversation_messages")
    );
    expect(stored).not.toContain('"toolName":"send_email"');
  });

  it("counts Intents against the change limit as the same model calls", async () => {
    const notes = ["Buy eggs", "Buy rice", "Buy tea", "Buy jam"].map(noteOf);
    const modelOwner = await ownerWithConnection(7467);
    const modelReply = await ask(7467, "write four things down", [
      {
        callTools: notes.map(({ callTool, input }) => ({
          tool: callTool,
          input,
        })),
      },
      { say: "Answered." },
    ]);
    const intentOwner = await ownerWithConnection(7468);
    const intentReply = await ask(7468, "write four things down", [
      runScriptWith(notes.map(intentOf)),
      { say: "Answered." },
    ]);

    expect(await notesOf(intentOwner)).toStrictEqual(await notesOf(modelOwner));
    expect(await notesOf(intentOwner)).toHaveLength(3);
    expect(intentReply?.text).toBe(modelReply?.text);
    expect(
      (intentResultsOf(lastToolResult()) as { outcome: string }[]).map(
        ({ outcome }) => outcome
      )
    ).toStrictEqual(["ran", "ran", "ran", "refused"]);
  });

  it("decides an Intent after an untrusted read as the same model call, with readOutsideText", async () => {
    const readNotes = runScriptWith([intentOf(noteOf("Dentist copy"))], {
      notes: true,
    });
    const untrustedNoteOwner = async (userId: number) => {
      const ownerId = await ownerWithConnection(userId);
      await askAsModel(userId, "note: dentist on Tuesday", noteOf("Dentist"));
      await sqlIn(ownerId, "UPDATE notes SET trust_level = 'untrusted'");
      return ownerId;
    };
    const modelOwner = await untrustedNoteOwner(7469);
    const modelReply = await ask(7469, "copy my notes", [
      runScriptWith([], { notes: true }),
      noteOf("Dentist copy"),
      { say: "Answered." },
    ]);
    const intentOwner = await untrustedNoteOwner(7470);
    const intentReply = await ask(7470, "copy my notes", [
      readNotes,
      { say: "Answered." },
    ]);

    expect(await notesOf(intentOwner)).toStrictEqual(await notesOf(modelOwner));
    expect(intentReply?.text).toBe(modelReply?.text);
    expect(JSON.stringify(lastToolResult())).toContain("[Untrusted Content:");
    const [modelRecord, intentRecord] = await Promise.all(
      [modelOwner, intentOwner].map(lastTraceRecordOf)
    );
    expect(await copyTrustOf(intentOwner)).toStrictEqual([
      { trust_level: "untrusted" },
    ]);
    expect(await copyTrustOf(modelOwner)).toStrictEqual(
      await copyTrustOf(intentOwner)
    );
    expect(modelRecord).toContain(
      '"trustLevelChange":{"trustLevel":"untrusted"'
    );
    expect(intentRecord).toContain(
      '"trustLevelChange":{"trustLevel":"untrusted"'
    );
    expect(intentRecord).toContain('"intents":[{');
    expect(intentRecord).toContain("Dentist copy");
  });

  it("makes each change after an untrusted File extract wait for the Owner, also an Intent", async () => {
    const userId = 7471;
    const ownerId = await ownerWithConnection(userId);
    await sqlIn(
      ownerId,
      "INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, name, source_event_id, channel, origin, trust_level, version, extract_state, extract, created_at) VALUES ('receipt-1', ?, 'photo', 'image/jpeg', 100, 'receipt.jpg', 'seed', 'telegram', 'owner_sent', 'untrusted', 1, 'done', 'Lidl 87,45', '2026-11-20T10:00:00.000Z')",
      ownerId
    );

    await ask(userId, "note my receipt total", [
      runScriptWith([intentOf(noteOf("Receipt 87,45"))], {
        fileExtracts: true,
      }),
      { say: "Answered." },
    ]);

    expect(await notesOf(ownerId)).toStrictEqual([]);
    const result = JSON.stringify(lastToolResult());
    expect(result).toContain(
      "[Text of a File that other people may have written]"
    );
    expect(result).toContain(
      String.raw`\"tool\":\"capture_note\",\"outcome\":\"waits_for_owner\"`
    );
    expect(await approvalsOf(ownerId)).toMatchObject([
      { tool_name: captureNoteToolName, trust_level: "untrusted" },
    ]);
    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt).toContain("waits_for_owner");
    expect(scriptCallIdOfIntent("call-1-intent-2")).toBe("call-1");
  });
});
