import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchFollowUpInstructions } from "../src/personal-agent/main-conversation-instructions.ts";
import { matchedWatchMarker } from "../src/trigger/trigger-values.ts";
import {
  fakeExtraction,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { pdfWithPages } from "./file-pdf.ts";
import { ownerInWarsaw } from "./routine-flow.ts";
import { telegramWebhook } from "./telegram-requests.ts";
import {
  multiTurnTimeout,
  sentTexts,
  setUpInput,
  startWatch,
} from "./trigger-flow.ts";

const invoiceFileWatch = {
  ...setUpInput,
  when: "a new invoice PDF arrives",
  sources: { fileExtracts: true },
  script: `
async function run(api) {
  const files = await api.fileExtracts({ search: "INVOICE" });
  return { values: files.map((file) => ({ key: file.id, values: { name: file.name } })) };
}`,
};

let nextUpdateId = 97_000;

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

const sendPdf = async (
  userId: number,
  extract: string,
  replies: readonly string[]
) => {
  fakeExtraction.text = extract;
  scriptModel(replies.map((reply) => ({ say: reply })));
  const sentBefore = fakeTelegram.sent.length;
  const callsBefore = fakeModel.doGenerateCalls.length;
  await telegramWebhook(pdfUpdate(userId));
  await vi.waitFor(
    () =>
      expect(fakeTelegram.sent.length).toBeGreaterThanOrEqual(
        sentBefore + replies.length
      ),
    { timeout: 10_000 }
  );
  return fakeModel.doGenerateCalls
    .slice(callsBefore)
    .map(({ prompt }) => JSON.stringify(prompt));
};

const downloaded = await pdfWithPages(1);

beforeEach(() => {
  resetFakes();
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

describe("A watched file that the Owner sends", () => {
  it(
    "tells the reply Turn to leave the follow-up to the Trigger Turn",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4701);
      await startWatch(4701, ownerId, invoiceFileWatch);

      const [reply = "", watchRun = ""] = await sendPdf(4701, "INVOICE 12", [
        "Kept your invoice.",
        "A new invoice arrived.",
      ]);

      expect(reply).toContain(matchedWatchMarker);
      expect(reply).toContain('\\"Invoices\\": tell the Owner when');
      expect(reply).toContain(watchFollowUpInstructions.slice(0, 40));
      expect(watchRun).not.toContain(matchedWatchMarker);
      expect(watchRun).not.toContain(watchFollowUpInstructions.slice(0, 40));
      expect(sentTexts().slice(-2)).toEqual([
        "Kept your invoice.",
        expect.stringContaining("A new invoice arrived."),
      ]);
    }
  );

  it(
    "says nothing about a watch when the file does not match",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4702);
      await startWatch(4702, ownerId, invoiceFileWatch);

      const [reply = ""] = await sendPdf(4702, "A holiday photo", [
        "Nice one.",
      ]);

      expect(reply).not.toContain(matchedWatchMarker);
    }
  );
});
