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

const pdfUpdate = (fromUserId: number, fields: object) => {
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
      ...fields,
    },
  };
};

const rowsOf = async (ownerId: string, query: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => state.storage.sql.exec(query).toArray()
  );

const sendPdf = async (
  userId: number,
  extract: string,
  fields: object = {}
) => {
  fakeExtraction.text = extract;
  scriptModel([{ say: "Got it" }]);
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(pdfUpdate(userId, fields));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    { timeout: 10_000 }
  );
};

const fileIdOf = async (ownerId: string) => {
  const [file] = await rowsOf(ownerId, "SELECT file_id FROM files");
  return String(file?.["file_id"]);
};

const sendLeaseOnAnEarlierDay = async (userId: number, extract: string) => {
  const ownerId = await addOwner(userId);
  await sendPdf(userId, extract);
  await rowsOf(
    ownerId,
    "UPDATE files SET created_at = '2026-11-02T09:00:00.000Z'"
  );
  return { ownerId, fileId: await fileIdOf(ownerId) };
};

const keepNotes = async (userId: number, texts: readonly string[]) => {
  scriptModel([
    ...texts.map((text) => ({
      callTool: notesToolName,
      input: { op: "add", text },
    })),
    { say: "Kept" },
  ]);
  await say(userId, texts.join(". "), fakeTelegram.sent.length);
};

const searchedFor = async (userId: number, query: string) => {
  scriptModel([
    { callTool: notesToolName, input: { op: "search", query } },
    { say: "Done" },
  ]);
  await say(userId, "a question", fakeTelegram.sent.length);
  return resultOf(notesToolName);
};

const textsOf = (notes: readonly { readonly text: string }[]) =>
  notes.map(({ text }) => text);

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
      { name: "another kind", input: { kind: "photo" }, count: 0 },
      { name: "a past day", input: { sentTo: "2000-01-01" }, count: 0 },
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

describe("one search of Notes and Files", { timeout: 60_000 }, () => {
  it("answers from a part of a lease that the question does not mention, and names the File", async () => {
    const userId = 9621;
    const { ownerId, fileId } = await sendLeaseOnAnEarlierDay(
      userId,
      `This lease is for the flat.\n${"clause ".repeat(1500)}\nNotice period of the lease: 3 months`
    );
    const [file] = await rowsOf(ownerId, "SELECT name FROM files");
    const answer = `Three months, from ${String(file?.["name"])}.`;
    scriptModel([
      {
        callTool: notesToolName,
        input: { op: "search", query: "notice period termination lease" },
      },
      { callTool: filesToolName, input: { op: "read", fileId, part: 2 } },
      { say: answer },
    ]);

    await say(userId, "what is my notice period?", fakeTelegram.sent.length);

    const found = resultOf(notesToolName);
    expect(found.notes).toEqual([]);
    expect(found.files).toEqual([
      {
        fileId,
        name: file?.["name"],
        kind: "pdf",
        forwarded: false,
        sentAt: expect.stringContaining("2026-11-02"),
        extractState: "done",
        partCount: 2,
        pageCount: 2,
        matchingParts: [2, 1],
      },
    ]);
    expect(lastPrompt()).toContain("Notice period of the lease: 3 months");
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe(answer);
  });

  it("gives as many Notes with a matching File as without one", async () => {
    const userId = 9622;
    await addOwner(userId);
    await keepNotes(
      userId,
      ["one", "two", "three", "four", "five", "six"].map(
        (day) => `Falcon meeting ${day}`
      )
    );
    const before = await searchedFor(userId, "Falcon");
    await sendPdf(userId, "Falcon Falcon Falcon budget");

    const after = await searchedFor(userId, "Falcon");

    expect(before.notes).toHaveLength(5);
    expect(before.files).toEqual([]);
    expect(textsOf(after.notes)).toEqual(textsOf(before.notes));
    expect(after.files).toHaveLength(1);
  });

  it.each([
    {
      language: "English",
      userId: 9631,
      note: "Ask the landlord about pets",
      extract: "No pets are allowed in the flat",
      query: "pet",
    },
    {
      language: "Polish",
      userId: 9632,
      note: "Zapytać o najem i kaucję",
      extract: "Umowa najmu. Kaucja: 2000 zł",
      query: "umowie najmem kaucji",
    },
    {
      language: "one of several words",
      userId: 9633,
      note: "The dog needs a vet",
      extract: "Dogs must be on a leash",
      query: "animal zwierzę dog puppy",
    },
    {
      language: "a word of another script",
      userId: 9634,
      note: "Купить чай",
      extract: "Чай: 200 г",
      query: "чай",
    },
  ])(
    "finds a Note and a File by the words of a query: $language",
    async ({ userId, note, extract, query }) => {
      await addOwner(userId);
      await keepNotes(userId, [note, "Buy milk"]);
      await sendPdf(userId, extract);

      const found = await searchedFor(userId, query);

      expect(textsOf(found.notes)).toEqual([note]);
      expect(found.files).toHaveLength(1);
      expect(found.files[0]).toMatchObject({ matchingParts: [1] });
    }
  );

  it.each([
    { name: "a PDF", pages: 2, extractState: "done", userId: 9641 },
    {
      name: "a PDF over 30 pages",
      pages: 31,
      extractState: "too_large",
      userId: 9642,
    },
  ])(
    "finds $name by a word that is only in the caption of the Owner",
    async ({ pages, extractState, userId }) => {
      await addOwner(userId);
      downloaded = await pdfWithPages(pages);
      await sendPdf(userId, "Model X200", { caption: "Boiler manual" });

      const found = await searchedFor(userId, "boilers");

      expect(found.files).toEqual([
        expect.objectContaining({
          ownerCaption: "Boiler manual",
          extractState,
          matchingParts: [],
        }),
      ]);
    }
  );

  it("neither finds nor shows the caption of a forwarded File", async () => {
    const userId = 9643;
    const ownerId = await addOwner(userId);
    await sendPdf(userId, "Model X200", {
      caption: "Boiler manual",
      forward_origin: {
        type: "hidden_user",
        sender_user_name: "Installer",
        date: 1_793_000_000,
      },
    });

    const byCaption = await searchedFor(userId, "boiler");
    const byExtract = await searchedFor(userId, "X200");

    expect(byCaption.files).toEqual([]);
    expect(byExtract.files).toEqual([
      expect.objectContaining({ forwarded: true, matchingParts: [1] }),
    ]);
    expect(byExtract.files[0]).not.toHaveProperty("ownerCaption");
    expect(await rowsOf(ownerId, "SELECT caption FROM files")).toEqual([
      { caption: null },
    ]);
  });

  it.each([
    { does: "only searched", reads: false, notes: 1, cards: 0 },
    { does: "read the File", reads: true, notes: 0, cards: 1 },
  ])(
    "lets a Turn that $does make $notes changes with no tap",
    async ({ reads, notes, cards }) => {
      const userId = reads ? 9623 : 9624;
      const { ownerId, fileId } = await sendLeaseOnAnEarlierDay(
        userId,
        "Notice period: 3 months"
      );
      scriptModel([
        {
          callTool: notesToolName,
          input: { op: "search", query: "notice period" },
        },
        ...(reads
          ? [{ callTool: filesToolName, input: { op: "read", fileId } }]
          : []),
        { callTool: notesToolName, input: { op: "add", text: "Call Ana" } },
        { say: "Kept" },
      ]);

      await say(
        userId,
        "look at the notice period and note to call Ana",
        fakeTelegram.sent.length
      );

      expect(await rowsOf(ownerId, "SELECT * FROM notes")).toHaveLength(notes);
      expect(
        await rowsOf(ownerId, "SELECT * FROM pending_approvals")
      ).toHaveLength(cards);
      expect(lastPrompt().includes("3 months")).toBe(reads);
    }
  );

  it("says that it does not know when no Note and no File matches", async () => {
    const userId = 9625;
    await sendLeaseOnAnEarlierDay(userId, "Notice period: 3 months");
    await keepNotes(userId, ["Buy milk"]);
    scriptModel([
      {
        callTool: notesToolName,
        input: { op: "search", query: "passport number" },
      },
      { say: "I do not know." },
    ]);

    await say(userId, "what is my passport number?", fakeTelegram.sent.length);

    expect(resultOf(notesToolName)).toEqual({ notes: [], files: [] });
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("I do not know.");
  });
});
