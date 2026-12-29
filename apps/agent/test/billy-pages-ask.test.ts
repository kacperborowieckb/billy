import { validTelegramLogin } from "@repo/billy-page/bench/telegram-login";
import {
  askAboutPagePath,
  pageReplyTargetOf,
} from "@repo/contracts/billy-page";
import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { askAboutPageText } from "../src/billy-page/page-asked-about.ts";
import { changesToolName } from "../src/receipt/changes-tool-names.ts";
import {
  changeCall,
  changesPage,
  deletesPage,
  firstFlat,
  lastUndoOf,
  ownerWithFlats,
  removeSecond,
  shownPageOf,
  twoFlats,
  undoesLast,
  withoutSecond,
} from "./billy-page-change-flow.ts";
import {
  cardsShown,
  distanceSource,
  loginOf,
  makePageCard,
  notesSource,
  noteTexts,
  openRequest,
  ownerWithRuns,
  pageInput,
} from "./billy-page-flow.ts";
import { deviceClient, newClientMessageId, waitFor } from "./device-client.ts";
import { newAddress, pairedOwner } from "./device-requests.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { resetJobModel } from "./fake-job-model.ts";
import {
  fakeTelegramMessageIdAt,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { keepNote } from "./forget-test-agent.ts";
import { say } from "./mcp-approval-flow.ts";
import { sqlIn } from "./routine-flow.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";

const multiTurnTimeout = { timeout: 60_000 };

const askInTelegram = async (userId: number, pageId: string) =>
  openRequest(await validTelegramLogin(loginOf(userId)), askAboutPagePath, {
    pageId,
  });

const namedPage = (pageId: string) =>
  `The Owner writes about this page of theirs: pageId ${pageId}.`;

const lastMessagePage = (pageId: string) =>
  `Your last message in this chat was about this page of the Owner: pageId ${pageId}.`;

const lastSituation = () => {
  const prompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
  const lastWords = prompt.findLast(({ role }) => role === "user");
  return JSON.stringify(lastWords?.content);
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(resetJobModel);

describe("Ask Billy about this page in Telegram", multiTurnTimeout, () => {
  it("sends a chat message that opens the reply, and the next words change that page and undo brings it back", async () => {
    const { userId, ownerId, pageId } = await ownerWithFlats(1_171_201);

    const response = await askInTelegram(userId, pageId);

    expect(await response.json()).toEqual({ asked: true });
    expect(fakeTelegram.sent.at(-1)?.body).toMatchObject({
      text: askAboutPageText("Flats"),
      reply_markup: { force_reply: true },
    });

    scriptModel([changeCall(pageId, withoutSecond), { say: "It is out." }]);
    await say(userId, removeSecond, fakeTelegram.sent.length);
    await cardsShown(2);

    expect(lastSituation()).toContain(lastMessagePage(pageId));
    expect(await shownPageOf(userId, pageId)).toMatchObject({
      version: 2,
      found: firstFlat,
    });

    await undoesLast(userId, ownerId);

    expect(await shownPageOf(userId, pageId)).toMatchObject({
      found: twoFlats,
    });
  });

  it("knows the page of the question also in a later reply to it, and forgets it after other messages", async () => {
    const { userId, pageId } = await ownerWithFlats(1_171_202);
    await askInTelegram(userId, pageId);
    const questionId = fakeTelegramMessageIdAt(fakeTelegram.sent.length - 1);
    scriptModel([{ say: "Hello." }]);
    await say(userId, "hi", fakeTelegram.sent.length);

    scriptModel([{ say: "Fine." }]);
    await say(userId, "how are you", fakeTelegram.sent.length);
    expect(lastSituation()).not.toContain(pageId);

    scriptModel([{ say: "It has two flats." }]);
    const sent = fakeTelegram.sent.length;
    await telegramWebhook(
      textUpdate({
        fromUserId: userId,
        text: "how many flats",
        replyToMessageId: questionId,
      })
    );
    await waitFor(() => expect(fakeTelegram.sent.length).toBeGreaterThan(sent));
    expect(lastSituation()).toContain(namedPage(pageId));
  });

  it("sends nothing for a deleted page, another Owner, or a Device", async () => {
    const { userId, ownerId, pageId } = await ownerWithFlats(1_171_203);
    const otherUserId = 1_171_204;
    await addOwner(otherUserId);
    const client = await deviceClient(ownerId);
    client.socket.close();
    const sent = fakeTelegram.sent.length;

    const other = await askInTelegram(otherUserId, pageId);
    const device = await sendToEdge(
      new Request(`https://agent.test${askAboutPagePath}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": newAddress(),
          Authorization: deviceAuthorizationOf(client.device),
        },
        body: JSON.stringify({ pageId }),
      })
    );

    expect([other.status, device.status]).toEqual([404, 401]);
    expect(fakeTelegram.sent).toHaveLength(sent);

    await deletesPage(userId, pageId);
    const afterDelete = await askInTelegram(userId, pageId);
    expect(afterDelete.status).toBe(404);
  });
});

describe("Forget and the question about a page", multiTurnTimeout, () => {
  it("deletes the question that names a forgotten version", async () => {
    const { userId, ownerId, runId } = await ownerWithRuns(1_171_205);
    await keepNote(ownerId, "Buy gels", "note-kept");
    const pageId = await makePageCard(
      userId,
      pageInput(
        [notesSource(noteTexts)],
        '<ul><li data-each="text in notes.texts">{{text}}</li></ul>'
      )
    );
    await changesPage(userId, pageId, {
      name: "Runs with Ana",
      sources: [{ kind: "kept", name: "notes" }, distanceSource(runId)],
    });
    await askInTelegram(userId, pageId);
    const itemsWithName = () =>
      sqlIn(
        ownerId,
        "SELECT text FROM display_transcript_items WHERE kind = 'BillyText' AND text LIKE '%Runs with Ana%'"
      );
    expect(await itemsWithName()).toContainEqual({
      text: askAboutPageText("Runs with Ana"),
    });

    await approveForget(
      userId,
      await askToForget(userId, ownerId, { routineIds: [runId] })
    );

    expect(await shownPageOf(userId, pageId)).toMatchObject({ version: 1 });
    expect(await itemsWithName()).toEqual([]);
  });
});

describe("Ask Billy about this page in the app", multiTurnTimeout, () => {
  it("gives the page to the next message, shows its name as the quote, changes it, and undo brings it back", async () => {
    const { userId, ownerId, pageId } = await ownerWithFlats(1_171_211);
    fakeApp.useMobileChannel();
    const client = await deviceClient(ownerId);
    const itemsShown = async () => {
      const { items } = await client.read({ _tag: "ReadNewest" });
      return items;
    };
    const pageItems = async () => {
      const items = await itemsShown();
      return items.filter(
        (item) =>
          item._tag === "BillyDocument" &&
          item.channel === "app" &&
          item.pageId === pageId
      );
    };
    const { length: cards } = await pageItems();

    scriptModel([changeCall(pageId, withoutSecond), { say: "It is out." }]);
    await client.sendText(
      newClientMessageId(),
      removeSecond,
      pageReplyTargetOf(pageId)
    );
    await waitFor(async () =>
      expect(await pageItems()).toHaveLength(cards + 1)
    );

    expect(lastSituation()).toContain(namedPage(pageId));
    expect(await itemsShown()).toContainEqual(
      expect.objectContaining({
        _tag: "OwnerText",
        text: removeSecond,
        repliedTo: expect.objectContaining({
          quoted: { from: "Billy", excerpt: "Flats" },
        }),
      })
    );
    expect(await shownPageOf(userId, pageId)).toMatchObject({
      version: 2,
      found: firstFlat,
    });

    scriptModel([
      {
        callTool: changesToolName,
        input: { op: "undo", itemId: await lastUndoOf(ownerId) },
      },
      { say: "It is back." },
    ]);
    await client.sendText(newClientMessageId(), "undo that");
    await waitFor(async () =>
      expect(await shownPageOf(userId, pageId)).toMatchObject({
        found: twoFlats,
      })
    );
    client.socket.close();
  });

  it("gives no page of another Owner", async () => {
    const { pageId } = await ownerWithFlats(1_171_212);
    const { ownerId } = await pairedOwner(1_171_213);
    fakeApp.useMobileChannel();
    const client = await deviceClient(ownerId);
    const calls = fakeModel.doGenerateCalls.length;
    scriptModel([{ say: "Which page?" }]);

    await client.sendText(
      newClientMessageId(),
      removeSecond,
      pageReplyTargetOf(pageId)
    );
    await waitFor(() =>
      expect(fakeModel.doGenerateCalls.length).toBeGreaterThan(calls)
    );

    expect(lastSituation()).not.toContain(namedPage(pageId));
    client.socket.close();
  });
});
