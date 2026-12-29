import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { filesToolName } from "../src/file/file-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  fakeExtraction,
  fakeExtractorModel,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { pdfWithPages } from "./file-pdf.ts";
import { say, toolOutputOf } from "./mcp-approval-flow.ts";
import { addOwner, telegramWebhook } from "./telegram-requests.ts";

let nextUpdateId = 96_000;

let downloaded: Uint8Array = new Uint8Array();

const pdfUpdate = (fromUserId: number) => {
  nextUpdateId += 1;
  return {
    update_id: nextUpdateId,
    message: {
      message_id: nextUpdateId,
      date: 1_794_000_000,
      chat: { id: fromUserId, type: "private" },
      from: { id: fromUserId, is_bot: false, first_name: "Owner" },
      document: {
        file_id: "pdf-1",
        mime_type: "application/pdf",
        file_size: 500,
      },
    },
  };
};

const rowsOf = async (ownerId: string, query: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => state.storage.sql.exec(query).toArray()
  );

const sendPdf = async (userId: number, extract: string) => {
  fakeExtraction.text = extract;
  scriptModel([{ say: "Got it" }]);
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(pdfUpdate(userId));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    { timeout: 10_000 }
  );
};

const fileIdOf = async (ownerId: string) => {
  const [file] = await rowsOf(ownerId, "SELECT file_id FROM files");
  return String(file?.["file_id"]);
};

const resultOf = (toolName: string) => JSON.parse(toolOutputOf(toolName)).value;

const lastPrompt = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

beforeEach(async () => {
  resetFakes();
  downloaded = await pdfWithPages(2);
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const url = String(input instanceof Request ? input.url : input);
    return Promise.resolve(
      url.includes("/getFile")
        ? Response.json({ ok: true, result: { file_path: "documents/f" } })
        : new Response(downloaded)
    );
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe(
  "a question about a File in a later Burst",
  { timeout: 30_000 },
  () => {
    it("is answered from the stored extract and makes the run untrusted", async () => {
      const userId = 9601;
      const ownerId = await addOwner(userId);
      await sendPdf(userId, "Notice period: 3 months");
      const fileId = await fileIdOf(ownerId);
      scriptModel([
        { callTool: filesToolName, input: { op: "read", fileId } },
        { callTool: notesToolName, input: { op: "add", text: "3 months" } },
        { say: "Three months" },
      ]);

      await say(
        userId,
        "what was the notice period?",
        fakeTelegram.sent.length
      );

      expect(lastPrompt()).toContain("[Untrusted Content:");
      expect(lastPrompt()).toContain("Notice period: 3 months");
      expect(fakeExtractorModel.doGenerateCalls).toHaveLength(1);
      expect(await rowsOf(ownerId, "SELECT * FROM notes")).toEqual([]);
      expect(
        await rowsOf(ownerId, "SELECT trust_level FROM pending_approvals")
      ).toEqual([{ trust_level: "untrusted" }]);
      expect(
        await rowsOf(ownerId, "SELECT * FROM file_text_reads")
      ).toHaveLength(2);
    });

    it("gets a Stub for a long extract, and reads one part by its number", async () => {
      const userId = 9602;
      const ownerId = await addOwner(userId);
      await sendPdf(userId, `${"clause ".repeat(2000)}\nlast words`);

      expect(lastPrompt()).toContain("Its text is long (2 parts)");
      expect(lastPrompt()).not.toContain("last words");
      expect(await rowsOf(ownerId, "SELECT * FROM file_text_reads")).toEqual(
        []
      );

      const fileId = await fileIdOf(ownerId);
      scriptModel([
        { callTool: filesToolName, input: { op: "read", fileId } },
        { say: "Long" },
      ]);
      await say(userId, "read my file", fakeTelegram.sent.length);
      expect(resultOf(filesToolName)).toMatchObject({ partCount: 2 });
      expect(resultOf(filesToolName)).not.toHaveProperty("text");

      scriptModel([
        { callTool: filesToolName, input: { op: "read", fileId, part: 2 } },
        { say: "The end" },
      ]);
      await say(userId, "and the end?", fakeTelegram.sent.length);
      expect(lastPrompt()).toContain("last words");
      expect(lastPrompt()).toContain("[Untrusted Content:");
    });

    it.each([
      { name: "words of its text", input: { query: "notice" }, count: 1 },
      { name: "words of its name", input: { query: "PDF" }, count: 1 },
      { name: "its kind", input: { kind: "pdf" }, count: 1 },
      { name: "another kind", input: { kind: "photo" }, count: 0 },
      { name: "a past day", input: { sentTo: "2000-01-01" }, count: 0 },
      { name: "a day range", input: { sentFrom: "2000-01-01" }, count: 1 },
      { name: "words that no File has", input: { query: "zebra" }, count: 0 },
    ])("is found by $name", async ({ input, count }) => {
      const userId = 9610 + (nextUpdateId % 1000);
      await addOwner(userId);
      await sendPdf(userId, "Notice period: 3 months");
      scriptModel([
        { callTool: filesToolName, input: { op: "find", ...input } },
        { say: "Done" },
      ]);

      await say(userId, "find it", fakeTelegram.sent.length);

      const { files } = resultOf(filesToolName);
      expect(files).toHaveLength(count);
    });

    it("comes after the File that has all words when it has only some of them", async () => {
      const userId = 9603;
      const ownerId = await addOwner(userId);
      await sendPdf(userId, "Budżet projektu Falcon");
      const otherEnding = await fileIdOf(ownerId);
      await sendPdf(userId, "Projekt Falcon: pierwsze spotkanie");
      await sendPdf(userId, "Lista zakupów");
      scriptModel([
        {
          callTool: filesToolName,
          input: { op: "find", query: "projekt Falcon" },
        },
        { say: "Done" },
      ]);

      await say(userId, "find it", fakeTelegram.sent.length);

      const { files } = resultOf(filesToolName);
      expect(files).toHaveLength(2);
      expect(files[1]).toMatchObject({ fileId: otherEnding });
    });
  }
);
