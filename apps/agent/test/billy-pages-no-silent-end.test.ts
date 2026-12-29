import { beforeEach, describe, expect, it } from "vitest";

import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { pageMessageNeedsTextMessage } from "../src/billy-page/billy-pages-messages.ts";
import { honestFailureText } from "../src/personal-agent/delivery.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import {
  cardReply,
  cardsShown,
  distanceSource,
  ownerWithRuns,
  pageInput,
  pageName,
} from "./billy-page-flow.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { say } from "./mcp-approval-flow.ts";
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

  it("says that it failed when the model never writes the sentence", async () => {
    const { runId } = await ownerWithRuns(1_181_004);
    scriptModel([makesPage(runId), noText, noText, noText]);

    await say(1_181_004, "show my runs on a page", fakeTelegram.sent.length);

    expect(sentTexts().at(-1)).toBe(honestFailureText);
  });
});
