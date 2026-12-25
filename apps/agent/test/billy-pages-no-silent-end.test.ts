import { beforeEach, describe, expect, it, vi } from "vitest";

import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { pageMessageNeedsTextMessage } from "../src/billy-page/billy-pages-messages.ts";
import { honestFailureText } from "../src/personal-agent/delivery.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import {
  cardReply,
  cardsShown,
  distanceSource,
  makePageCard,
  ownerWithRuns,
  pageCards,
  pageInput,
  pageName,
} from "./billy-page-flow.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { say } from "./mcp-approval-flow.ts";
import { countOf } from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { sentTexts } from "./trigger-flow.ts";

const multiTurnTimeout = { timeout: 30_000 };

const silence = { callTool: staySilentToolName, input: {} };

const reaction = { callTool: reactToolName, input: { emoji: "👍" } };

const noText = { say: "" };

const makesPage = (runId: string) => ({
  callTool: billyPagesToolName,
  input: pageInput([distanceSource(runId)]),
});

const newestModelRequest = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

const ownerWithPage = async (userId: number) => {
  const { ownerId, runId } = await ownerWithRuns(userId);
  const pageId = await makePageCard(userId, pageInput([distanceSource(runId)]));
  return { userId, ownerId, pageId };
};

beforeEach(() => {
  resetFakes();
});

describe("a Turn with a page card to send", multiTurnTimeout, () => {
  it.each([
    { end: "silence", userId: 1_181_001, call: silence },
    { end: "a reaction", userId: 1_181_002, call: reaction },
  ])(
    "refuses $end, and the Owner gets a sentence and the card",
    async ({ userId, call }) => {
      const { runId } = await ownerWithRuns(userId);
      const textsBefore = sentTexts().length;
      scriptModel([makesPage(runId), call, { say: cardReply }]);

      await say(userId, "show my runs on a page", fakeTelegram.sent.length);

      const [card] = await cardsShown(1);
      expect(card?.caption).toBe(pageName);
      expect(sentTexts().slice(textsBefore)).toEqual([cardReply]);
      expect(fakeTelegram.reactions).toEqual([]);
      expect(newestModelRequest()).toContain(pageMessageNeedsTextMessage);
    }
  );

  it("asks the model again for the sentence when it ends with no text", async () => {
    const { runId } = await ownerWithRuns(1_181_003);
    scriptModel([makesPage(runId), noText, { say: cardReply }]);

    await say(1_181_003, "show my runs on a page", fakeTelegram.sent.length);

    await cardsShown(1);
    expect(sentTexts().at(-1)).toBe(cardReply);
  });

  it("keeps the sentence of code about a changed page as the text", async () => {
    const { userId, pageId } = await ownerWithPage(1_181_007);
    scriptModel([
      {
        callTool: billyPagesToolName,
        input: {
          op: "change",
          pageId,
          request: "My runs with a new name",
          name: "Runs",
        },
      },
      reaction,
      noText,
    ]);

    await say(userId, "call it Runs", fakeTelegram.sent.length);

    const cards = await cardsShown(2);
    expect(cards.at(-1)?.caption).toBe("Runs");
    expect(sentTexts().at(-1)).toBe(`I changed the page "${pageName}".`);
    expect(fakeTelegram.reactions).toEqual([]);
  });

  it("says that it failed when the model never writes the sentence", async () => {
    const { runId } = await ownerWithRuns(1_181_004);
    scriptModel([makesPage(runId), noText, noText, noText]);

    await say(1_181_004, "show my runs on a page", fakeTelegram.sent.length);

    expect(sentTexts().at(-1)).toBe(honestFailureText);
  });

  it("can stay silent in the next Turn, because the card is sent", async () => {
    const { userId, ownerId } = await ownerWithPage(1_181_005);
    const textsBefore = sentTexts().length;
    scriptModel([silence]);

    await telegramWebhook(textUpdate({ fromUserId: userId, text: "👍" }));

    await vi.waitFor(async () =>
      expect(
        await countOf(ownerId, "journal_entries WHERE kind = 'StayedSilent'")
      ).toBe(1)
    );
    expect(sentTexts()).toHaveLength(textsBefore);
    expect(pageCards()).toHaveLength(1);
  });
});

describe("a Turn with a file of a page to send", multiTurnTimeout, () => {
  it("refuses silence, and the Owner gets a sentence and the file", async () => {
    const { userId, pageId } = await ownerWithPage(1_181_006);
    scriptModel([
      {
        callTool: billyPagesToolName,
        input: { op: "copy", pageId, form: "pdf" },
      },
      silence,
      { say: "The PDF comes now." },
    ]);

    await say(userId, "send it as a PDF", fakeTelegram.sent.length);

    await vi.waitFor(() => expect(fakeTelegram.documents).toHaveLength(1), {
      timeout: 10_000,
    });
    expect(sentTexts().at(-1)).toBe("The PDF comes now.");
  });
});
