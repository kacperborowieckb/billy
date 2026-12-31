import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ownerComputerStepName } from "../src/browser/owner-computer-forget-step.ts";
import { Files } from "../src/file/files.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import {
  fakeFileDeletes,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  conversationRow,
  everyStoreText,
  execute,
  keepNote,
  noteIdOf,
  rowsOf,
  waitForReplies,
} from "./forget-test-agent.ts";
import { keptPhoto } from "./kept-files.ts";
import { pressApprove } from "./mcp-approval-flow.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { forgetPlanCard } from "./trigger-forget-flow.ts";

const extractText = "The notice period is 90 days";

const progressRow = (eventId: string, message: string) =>
  `INSERT INTO turn_progress (event_id, message, recorded_at) VALUES ('${eventId}', '${message}', '2026-12-08T10:00:00.000Z')`;

const keepLease = async (ownerId: string, ownerCaption?: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* keepLeaseEffect() {
        const files = yield* Files;
        const { fileId } = yield* files.keep({ ...keptPhoto, ownerCaption });
        yield* files.keep(keptPhoto);
        yield* files.recordExtract(fileId, {
          state: "done",
          text: extractText,
        });
        yield* files.recordTextRead(fileId, "turn-file");
        return fileId;
      })
    )
  );

const journalRow = (kind: string, eventId: string, scheduleId: string) =>
  `INSERT INTO journal_entries (owner_id, recorded_at, kind, event_id, record) VALUES ('owner', '2026-12-08T10:00:00.000Z', '${kind}', '${eventId}', '{"_tag":"${kind}","eventId":"${eventId}","scheduleId":"${scheduleId}"}')`;

const storedObjectsOf = async (ownerId: string) => {
  const { objects } = await env.FILES.list({
    prefix: `owners/${ownerId}/files/`,
  });
  return objects;
};

const previewAndApprovePicked = async (
  userId: number,
  ownerId: string,
  picked: { readonly noteIds?: string[]; readonly fileIds?: string[] }
) => {
  scriptModel([
    {
      callTool: forgetPreviewToolName,
      input: { noteIds: [], profileEntryIds: [], ...picked },
    },
    { say: "Tap Approve to delete it." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "Forget my lease" })
  );
  await waitForReplies(2);
  const approval = await forgetPlanCard(ownerId);
  const preview = String(approval["owner_summary"]);
  await pressApprove(userId, approval);
  await waitForReplies(3);
  return preview;
};

const previewAndApprove = (userId: number, ownerId: string, fileId: string) =>
  previewAndApprovePicked(userId, ownerId, { fileIds: [fileId] });

beforeEach(() => {
  resetFakes();
});

afterEach(() => {
  resetFakes();
});

describe("a Forget of a File", () => {
  it("keeps one File for one Event, and keeps the R2 delete open until the alarm finishes it", async () => {
    const ownerId = await addOwner(310_001);
    const fileId = await keepLease(ownerId);
    expect(await rowsOf(ownerId, "SELECT * FROM files")).toHaveLength(1);
    expect(await storedObjectsOf(ownerId)).toHaveLength(1);
    fakeFileDeletes.failuresLeft = 1;

    await previewAndApprove(310_001, ownerId, fileId);

    expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
      "This is not finished: delete the stored files"
    );
    expect(await rowsOf(ownerId, "SELECT * FROM forget_runs")).toHaveLength(1);
    const [tombstone] = await rowsOf<{ record: string }>(
      ownerId,
      "SELECT record FROM journal_entries WHERE kind = 'Forgotten'"
    );
    expect(JSON.parse(tombstone?.record ?? "{}")).toMatchObject({
      fileIds: [fileId],
      openSteps: ["delete the stored files", ownerComputerStepName],
    });
    expect(await storedObjectsOf(ownerId)).toHaveLength(1);

    await runInDurableObject(await agentOf(ownerId), async (instance) => {
      await instance.fireDueSchedules();
    });

    expect(await storedObjectsOf(ownerId)).toHaveLength(0);
    expect(await rowsOf(ownerId, "SELECT * FROM forget_runs")).toHaveLength(0);
    const kept = await everyStoreText(ownerId);
    expect(
      kept.filter(
        (row) =>
          !row.includes("ForgetStepDone") &&
          (row.includes(fileId) || row.includes(extractText))
      )
    ).toEqual([]);
  }, 20_000);

  it("deletes the Notes and Proactive Messages that quote the extract, also a copy made through a Note in a later Turn", async () => {
    const ownerId = await addOwner(310_002);
    await keepNote(ownerId, "Apartment", "turn-before");
    await keepNote(ownerId, "Buy milk", "turn-before");
    const apartment = await noteIdOf(ownerId, "Apartment");
    await execute(ownerId, [
      progressRow("turn-before", `notes returned ${apartment}`),
      conversationRow("turn-before", `Remembered ${apartment}`),
    ]);
    const fileId = await keepLease(ownerId);
    await keepNote(ownerId, "Notice period: 90 days", "turn-file");
    const first = await noteIdOf(ownerId, "Notice period: 90 days");
    await execute(ownerId, [
      progressRow("turn-later", `notes returned ${first}`),
    ]);
    await keepNote(ownerId, "Move out needs 90 days", "turn-later");
    await execute(ownerId, [
      conversationRow("turn-later", `notes returned ${first}`),
      `INSERT INTO proactive_messages (event_id, open_loop_ids, planned_at) VALUES ('turn-proactive', '["${first}"]', '2026-12-01T10:00:00.000Z')`,
      conversationRow("turn-proactive", "Your notice period is 90 days"),
      `INSERT INTO journal_entries (owner_id, recorded_at, kind, event_id, record) VALUES ('owner', '2026-12-08T10:00:00.000Z', 'NoteUpdated', 'turn-file', '{"_tag":"NoteUpdated","eventId":"turn-file","noteId":"${apartment}","change":"text"}')`,
      `UPDATE notes SET text = 'Apartment: 90 days notice' WHERE note_id = '${apartment}'`,
    ]);

    const preview = await previewAndApprove(310_002, ownerId, fileId);

    expect(preview).toContain("lease.jpg");
    expect(preview).toContain("Notice period: 90 days");
    expect(preview).toContain("Move out needs 90 days");
    expect(preview).toContain("Apartment: 90 days notice");
    expect(await rowsOf(ownerId, "SELECT text FROM notes")).toEqual([
      { text: "Buy milk" },
    ]);
    expect(
      await rowsOf(ownerId, "SELECT * FROM proactive_messages")
    ).toHaveLength(0);
    const kept = await everyStoreText(ownerId);
    expect(kept.filter((row) => row.includes("90 days"))).toEqual([]);
    expect(await storedObjectsOf(ownerId)).toHaveLength(0);
    expect(fakeTelegram.sent.at(-1)?.body.text).not.toContain("not finished");
  }, 20_000);

  it("keeps a Note of a Turn whose search only found the File", async () => {
    const ownerId = await addOwner(310_006);
    const fileId = await keepLease(ownerId);
    scriptModel([
      { callTool: notesToolName, input: { op: "search", query: "notice" } },
      { callTool: notesToolName, input: { op: "add", text: "Call Ana" } },
      { say: "Kept" },
    ]);
    await telegramWebhook(
      textUpdate({ fromUserId: 310_006, text: "Note to call Ana" })
    );
    await waitForReplies(1);
    const found = await everyStoreText(ownerId);
    expect(found.some((row) => row.includes("matchingParts"))).toBe(true);
    resetFakes();

    await previewAndApprove(310_006, ownerId, fileId);

    expect(await rowsOf(ownerId, "SELECT text FROM notes")).toEqual([
      { text: "Call Ana" },
    ]);
    const kept = await everyStoreText(ownerId);
    expect(kept.filter((row) => row.includes("matchingParts"))).toEqual([]);
  }, 20_000);

  it("removes the caption, and keeps the File, when only a Note of its Turn is forgotten", async () => {
    const ownerId = await addOwner(310_007);
    const fileId = await keepLease(ownerId, "Boiler manual");
    await keepNote(ownerId, "The boiler is old", "turn-file");

    await previewAndApprovePicked(310_007, ownerId, {
      noteIds: [await noteIdOf(ownerId, "The boiler is old")],
    });

    expect(await rowsOf(ownerId, "SELECT file_id FROM files")).toEqual([
      { file_id: fileId },
    ]);
    const kept = await everyStoreText(ownerId);
    expect(kept.filter((row) => /boiler/iu.test(row))).toEqual([]);
  }, 20_000);

  it("follows a fired Scheduled Task, and leaves a Reminder that a File Turn only moved", async () => {
    const ownerId = await addOwner(310_005);
    const fileId = await keepLease(ownerId);
    await execute(ownerId, [
      journalRow("ScheduleSet", "turn-file", "schedule-lease"),
      journalRow("ScheduleChanged", "turn-file", "schedule-gym"),
      journalRow("ScheduleFired", "fired-lease", "schedule-lease"),
    ]);

    expect(
      await rowsOf(ownerId, "SELECT record_id FROM file_record_copies")
    ).toEqual([{ record_id: "schedule-lease" }]);
    expect(
      await rowsOf(
        ownerId,
        `SELECT event_id FROM file_text_reads WHERE file_id = '${fileId}' ORDER BY event_id`
      )
    ).toEqual([{ event_id: "fired-lease" }, { event_id: "turn-file" }]);
  });

  it("runs the approved plan of one File over the Turn cap that has a derived Note", async () => {
    const ownerId = await addOwner(310_004);
    const fileId = await keepLease(ownerId);
    await keepNote(ownerId, "Notice period: 90 days", "turn-file");
    await execute(
      ownerId,
      Array.from({ length: 201 }, (_, index) =>
        conversationRow(`turn-${index}`, `Stub of File ${fileId}`)
      )
    );

    await previewAndApprove(310_004, ownerId, fileId);

    expect(await rowsOf(ownerId, "SELECT * FROM files")).toHaveLength(0);
    expect(await rowsOf(ownerId, "SELECT * FROM notes")).toHaveLength(0);
    expect(
      await rowsOf(ownerId, "SELECT * FROM file_record_copies")
    ).toHaveLength(0);
  }, 20_000);
});
