import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { base64OfBytes } from "../src/base64.ts";
import { filesToolName } from "../src/file/file-tool-names.ts";
import { Files } from "../src/file/files.ts";
import { unknownFileMessage } from "../src/file/read-file-tool.ts";
import {
  noOriginalMessage,
  originalMissingMessage,
  originalNotSentMessage,
} from "../src/file/send-original-tool.ts";
import { unconfirmedToolMessage } from "../src/personal-agent/recorded-tool.ts";
import { objectKeysOf } from "./billy-page-copies-flow.ts";
import {
  deviceClient,
  newClientMessageId,
  rowsOf,
  waitFor,
  waitForInboxDone,
} from "./device-client.ts";
import { pairedOwner, uploadRequest } from "./device-requests.ts";
import { fakeApp } from "./fake-app-channel.ts";
import {
  fakeExtraction,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { pdfWithPages } from "./file-pdf.ts";
import { agentOf } from "./forget-test-agent.ts";
import { say, toolOutputOf } from "./mcp-approval-flow.ts";
import { addOwner, telegramWebhook } from "./telegram-requests.ts";

let nextUpdateId = 1_374_000;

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

const sendPdf = async (userId: number, pages = 2) => {
  downloaded = await pdfWithPages(pages);
  scriptModel([{ say: "Got it" }]);
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(pdfUpdate(userId));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    { timeout: 10_000 }
  );
};

const fileIdsOf = async (ownerId: string) => {
  const files = await rowsOf<{ file_id: string }>(
    ownerId,
    "SELECT file_id FROM files ORDER BY rowid"
  );
  return files.map((file) => file.file_id);
};

const ownerWithPdf = async (userId: number, pages?: number) => {
  const ownerId = await addOwner(userId);
  await sendPdf(userId, pages);
  const [fileId = ""] = await fileIdsOf(ownerId);
  return { ownerId, fileId };
};

const callFiles = (input: Record<string, unknown>) => ({
  callTool: filesToolName,
  input,
});

const askForOriginal = async (userId: number, fileId: string) => {
  scriptModel([
    callFiles({ op: "send_original", fileId }),
    { say: "That is all I can say" },
  ]);
  await say(userId, "send me my lease", fakeTelegram.sent.length);
  return toolOutputOf(filesToolName);
};

beforeEach(() => {
  resetFakes();
  fakeExtraction.text = "Notice period: 3 months";
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const url = String(input instanceof Request ? input.url : input);
    return Promise.resolve(
      url.includes("/getFile")
        ? Response.json({ ok: true, result: { file_path: "documents/f" } })
        : new Response(new Uint8Array(downloaded))
    );
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("The original of a File", { timeout: 30_000 }, () => {
  it.each([
    { name: "a PDF", userId: 1_374_001, pages: 2 },
    {
      name: "a PDF that is too long to read",
      userId: 1_374_002,
      pages: 31,
    },
  ])(
    "comes back once into the Telegram chat with no tap, also after a read of $name",
    async ({ userId, pages }) => {
      const { ownerId, fileId } = await ownerWithPdf(userId, pages);
      const textsBefore = fakeTelegram.sent.length;
      scriptModel([
        callFiles({ op: "read", fileId }),
        callFiles({ op: "send_original", fileId }),
        { say: "Here is your lease" },
      ]);

      await say(userId, "send me my lease", textsBefore);

      expect(fakeTelegram.documents).toHaveLength(1);
      const [document] = fakeTelegram.documents;
      expect(document?.chatId).toBe(userId);
      expect(document?.filename).toMatch(/^PDF [\d-]+ [\d-]+ UTC\.pdf$/u);
      expect(document?.bytes).toEqual(downloaded);
      expect(toolOutputOf(filesToolName)).toContain('"sent":true');
      expect(
        fakeTelegram.sent.slice(textsBefore).map(({ body }) => body.text)
      ).toEqual(["Here is your lease"]);
      expect(await rowsOf(ownerId, "SELECT * FROM pending_approvals")).toEqual(
        []
      );
      expect(await fileIdsOf(ownerId)).toEqual([fileId]);
      expect(await objectKeysOf(ownerId)).toHaveLength(1);
    }
  );

  it("comes back into the app when the Owner asks there", async () => {
    fakeApp.useMobileChannel();
    const { ownerId } = await pairedOwner(1_374_003);
    const app = await deviceClient(ownerId);
    const original = await pdfWithPages(1);
    scriptModel([{ say: "Got it" }]);
    await uploadRequest(
      app.device,
      {
        clientMessageId: newClientMessageId(),
        mediaType: "application/pdf",
        byteSize: original.byteLength,
        recordedByOwner: false,
      },
      original
    );
    await waitFor(async () => {
      expect(await fileIdsOf(ownerId)).toHaveLength(1);
    });
    await waitForInboxDone(ownerId);
    const [fileId = ""] = await fileIdsOf(ownerId);
    scriptModel([
      callFiles({ op: "send_original", fileId }),
      { say: "Here is your lease" },
    ]);

    await app.sendText(newClientMessageId(), "send me my lease");
    await waitForInboxDone(ownerId);

    const { items } = await app.read({ _tag: "ReadNewest" });
    const documents = items.filter(({ _tag }) => _tag === "BillyDocument");
    expect(documents).toMatchObject([{ channel: "app" }]);
    const shown = await app.readDocument(documents[0]?.itemId ?? "");
    expect(shown).toMatchObject({
      _tag: "Document",
      filename: expect.stringMatching(/\.pdf$/u),
      base64: base64OfBytes(original),
    });
    expect(fakeTelegram.documents).toEqual([]);
    app.socket.close();
  });

  it("stays in place when two Files fit, and Billy asks which one", async () => {
    const userId = 1_374_004;
    await ownerWithPdf(userId);
    await sendPdf(userId);
    scriptModel([
      callFiles({ op: "find", query: "notice" }),
      { say: "Which lease do you mean?" },
    ]);

    await say(userId, "send me my lease", fakeTelegram.sent.length);

    const { files } = JSON.parse(toolOutputOf(filesToolName)).value;
    expect(files).toHaveLength(2);
    expect(fakeTelegram.documents).toEqual([]);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
      "Which lease do you mean?"
    );
  });

  it("gives the model a plain failure when the object is missing", async () => {
    const userId = 1_374_005;
    const { ownerId, fileId } = await ownerWithPdf(userId);
    await env.FILES.delete(await objectKeysOf(ownerId));

    const output = await askForOriginal(userId, fileId);

    expect(output).toContain(originalMissingMessage);
    expect(fakeTelegram.documents).toEqual([]);
  });

  it("gives the model a plain failure when Telegram refuses the document", async () => {
    const userId = 1_374_006;
    const { fileId } = await ownerWithPdf(userId);
    fakeTelegram.refuseDocuments();

    const output = await askForOriginal(userId, fileId);

    expect(output).toContain(originalNotSentMessage);
    expect(output).not.toContain('"sent"');
    expect(fakeTelegram.documents).toHaveLength(1);
  });

  it("is not confirmed when the answer of Telegram is lost, because it may be in the chat", async () => {
    const userId = 1_374_010;
    const { fileId } = await ownerWithPdf(userId);
    fakeTelegram.loseDocumentAnswers();

    const output = await askForOriginal(userId, fileId);

    expect(output).toContain(unconfirmedToolMessage);
    expect(output).not.toContain('"sent"');
  });

  it("does not exist for a text that a Background Job made", async () => {
    const userId = 1_374_007;
    const ownerId = await addOwner(userId);
    const fileId = await runInDurableObject(
      await agentOf(ownerId),
      async (instance) => {
        const file = await instance.runtime.runPromise(
          Files.use((files) =>
            files.keepJobText({
              jobId: "job-1",
              sourceEventId: "job-1:result",
              name: "Result of a Background Job",
              text: "Three flats",
              trustLevel: "owner",
            })
          )
        );
        return file.fileId;
      }
    );

    const output = await askForOriginal(userId, fileId);

    expect(output).toContain(noOriginalMessage);
    expect(fakeTelegram.documents).toEqual([]);
  });

  it("never goes to another Owner", async () => {
    const { fileId } = await ownerWithPdf(1_374_008);
    const strangerId = 1_374_009;
    await addOwner(strangerId);

    const output = await askForOriginal(strangerId, fileId);

    expect(output).toContain(unknownFileMessage);
    expect(fakeTelegram.documents).toEqual([]);
  });
});
