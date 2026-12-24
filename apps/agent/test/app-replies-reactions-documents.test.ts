import type { TranscriptItem } from "@repo/contracts/transcript";
import { runInDurableObject } from "cloudflare:test";
import { Effect, Option } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { mobileChannelOf } from "../src/channels/app/mobile-channel.ts";
import type { Channel } from "../src/channels/channel.ts";
import { reactionChoices } from "../src/channels/reactions.ts";
import { recordedInTranscript } from "../src/channels/transcript-recorded-channel.ts";
import { DisplayTranscript } from "../src/display-transcript/display-transcript.ts";
import type { TranscriptSinks } from "../src/display-transcript/transcript-sinks.ts";
import { Files } from "../src/file/files.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import {
  agentOf,
  deviceClient,
  newClientMessageId,
  rowsOf,
  shownOf,
  waitFor,
  waitForInboxDone,
} from "./device-client.ts";
import { fakeApp, fakeAppChannel } from "./fake-app-channel.ts";
import { useFakeClock } from "./fake-clock.ts";
import {
  fakeModel,
  fakeReplyPrefix,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const withSinks = async <A>(
  ownerId: string,
  use: (sinks: TranscriptSinks) => Effect.Effect<A>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      DisplayTranscript.use((transcript) =>
        use({ transcript, sockets: { notify: () => Effect.void } })
      )
    )
  );

const confirmingTelegram: Channel["Service"] = {
  ...fakeAppChannel,
  name: "telegram",
  sendDocument: () =>
    Effect.succeed({ _tag: "Confirmed", channelMessageId: "601" }),
};

const failingTelegram: Channel["Service"] = {
  ...confirmingTelegram,
  sendDocument: () =>
    Effect.succeed({ _tag: "Failed", reason: "Telegram refused the file" }),
};

const reactionLineOf = (callIndex: number) => {
  const system = fakeModel.doGenerateCalls[callIndex]?.prompt.find(
    (message) => message.role === "system"
  );
  return /Choose only from these reactions: (?<choices>[^.]*)\./u.exec(
    JSON.stringify(system)
  )?.groups?.choices;
};

const itemWithText = (items: readonly TranscriptItem[], text: string) =>
  items.find(
    (item) =>
      (item._tag === "OwnerText" || item._tag === "BillyText") &&
      item.text === text
  );

const detailsDocument = {
  conversationId: "app",
  filename: "approval-1.txt",
  text: '{\n  "tool": "set_schedule"\n}',
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeApp.useMobileChannel();
});

describe("reactions in the app", { timeout: 40_000 }, () => {
  it("gives the model one reactionChoices in an app Turn and in a Telegram Turn", async () => {
    const ownerId = await ownerInWarsaw(588_001);
    const app = await deviceClient(ownerId);

    await app.sendText(newClientMessageId(), "hello from the app");
    await waitForInboxDone(ownerId);
    await telegramWebhook(textUpdate({ fromUserId: 588_001, text: "hi" }));
    await waitFor(() => {
      expect(fakeTelegram.sent).toHaveLength(1);
    });
    await waitForInboxDone(ownerId);

    expect(fakeModel.doGenerateCalls).toHaveLength(2);
    expect(reactionLineOf(0)).toBe(reactionChoices.join(" "));
    expect(reactionLineOf(1)).toBe(reactionLineOf(0));
    app.socket.close();
  });

  it("maps a reaction that is not allowed to the close match of Telegram and shows it on the Owner message", async () => {
    const ownerId = await ownerInWarsaw(588_002);
    const app = await deviceClient(ownerId);
    const clientMessageId = newClientMessageId();
    scriptModel([{ callTool: reactToolName, input: { emoji: "✅" } }]);

    await app.sendText(clientMessageId, "done with the report");
    await waitForInboxDone(ownerId);
    scriptModel([{ callTool: reactToolName, input: { emoji: "✅" } }]);
    await telegramWebhook(
      textUpdate({ fromUserId: 588_002, text: "done with the slides" })
    );
    await waitFor(() => {
      expect(fakeTelegram.reactions).toHaveLength(1);
    });
    await waitForInboxDone(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(fakeTelegram.reactions.map(({ emoji }) => emoji)).toEqual(["👌"]);
    expect(page.items.filter(({ _tag }) => _tag === "BillyReaction")).toEqual([
      expect.objectContaining({
        channel: "app",
        reactsToChannelMessageId: clientMessageId,
        emoji: "👌",
      }),
      expect.objectContaining({ channel: "telegram", emoji: "👌" }),
    ]);
    app.socket.close();
  });

  it("shows a reaction, not a text, when the model writes react as its reply", async () => {
    const ownerId = await ownerInWarsaw(588_041);
    const app = await deviceClient(ownerId);
    const clientMessageId = newClientMessageId();
    scriptModel([{ say: reactToolName }]);

    await app.sendText(clientMessageId, "good");
    await waitForInboxDone(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(page.items.filter(({ _tag }) => _tag === "BillyReaction")).toEqual([
      expect.objectContaining({
        channel: "app",
        reactsToChannelMessageId: clientMessageId,
        emoji: "👍",
      }),
    ]);
    expect(page.items.filter(({ _tag }) => _tag === "BillyText")).toEqual([]);
    app.socket.close();
  });
});

describe("reply quotes in the app", { timeout: 40_000 }, () => {
  it("gives the replied-to id of an app reply in the Event and quotes the older message", async () => {
    const ownerId = await ownerInWarsaw(588_003);
    const app = await deviceClient(ownerId);

    await app.sendText(newClientMessageId(), "first");
    await waitForInboxDone(ownerId);
    const firstPage = await app.read({ _tag: "ReadNewest" });
    const answer = itemWithText(firstPage.items, `${fakeReplyPrefix}first`);
    expect(answer?._tag).toBe("BillyText");
    const answerId =
      answer?._tag === "BillyText" ? answer.channelMessageId : "missing";
    const replyId = newClientMessageId();
    await app.sendText(replyId, "why that?", answerId);
    await waitForInboxDone(ownerId);

    expect(
      await rowsOf(
        ownerId,
        `SELECT replied_to_channel_message_id AS repliedTo FROM inbox_events WHERE channel_message_id = '${replyId}'`
      )
    ).toEqual([{ repliedTo: answerId }]);
    const page = await app.read({ _tag: "ReadNewest" });
    expect(itemWithText(page.items, "why that?")).toMatchObject({
      _tag: "OwnerText",
      repliedTo: {
        channelMessageId: answerId,
        quoted: { from: "Billy", excerpt: `${fakeReplyPrefix}first` },
      },
    });
    app.socket.close();
  });

  it("quotes the Owner message that a late answer of Billy replies to, in the app and from Telegram", async () => {
    const ownerId = await ownerInWarsaw(588_004);
    const app = await deviceClient(ownerId);
    const clientMessageId = newClientMessageId();
    await app.sendText(clientMessageId, "what about lunch?");
    await waitForInboxDone(ownerId);
    await telegramWebhook(
      textUpdate({ fromUserId: 588_004, text: "and dinner?", messageId: 401 })
    );
    await waitForInboxDone(ownerId);

    await withSinks(ownerId, (sinks) =>
      Effect.all([
        mobileChannelOf(sinks).send({
          conversationId: "app",
          inReplyTo: clientMessageId,
          text: "Lunch is at noon",
        }),
        recordedInTranscript(confirmingTelegram)(sinks).send({
          conversationId: "1",
          inReplyTo: "401",
          text: "Dinner is at seven",
        }),
        recordedInTranscript(confirmingTelegram)(sinks).send({
          conversationId: "1",
          inReplyTo: "1",
          text: "That one is gone",
        }),
      ])
    );
    const page = await app.read({ _tag: "ReadNewest" });

    expect(itemWithText(page.items, "Lunch is at noon")).toMatchObject({
      channel: "app",
      repliedTo: {
        channelMessageId: clientMessageId,
        quoted: { from: "Owner", excerpt: "what about lunch?" },
      },
    });
    expect(itemWithText(page.items, "Dinner is at seven")).toMatchObject({
      channel: "telegram",
      repliedTo: {
        channelMessageId: "401",
        quoted: { from: "Owner", excerpt: "and dinner?" },
      },
    });
    expect(itemWithText(page.items, "That one is gone")).toMatchObject({
      repliedTo: { channelMessageId: "1" },
    });
    expect(itemWithText(page.items, "That one is gone")).not.toHaveProperty(
      "repliedTo.quoted"
    );
    app.socket.close();
  });

  it("quotes only a message of the same Channel and cuts a long text", async () => {
    const ownerId = await ownerInWarsaw(588_005);
    const longText = `${"x".repeat(250)} end`;
    await telegramWebhook(
      textUpdate({ fromUserId: 588_005, text: longText, messageId: 501 })
    );
    await waitForInboxDone(ownerId);
    await withSinks(ownerId, (sinks) =>
      Effect.all([
        mobileChannelOf(sinks).send({
          conversationId: "app",
          inReplyTo: "501",
          text: "Not a Telegram quote",
        }),
        recordedInTranscript(confirmingTelegram)(sinks).send({
          conversationId: "1",
          inReplyTo: "501",
          text: "A Telegram quote",
        }),
      ])
    );
    const app = await deviceClient(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(itemWithText(page.items, "Not a Telegram quote")).not.toHaveProperty(
      "repliedTo.quoted"
    );
    expect(itemWithText(page.items, "A Telegram quote")).toMatchObject({
      repliedTo: { quoted: { from: "Owner", excerpt: "x".repeat(200) } },
    });
    app.socket.close();
  });
});

describe("documents in the app", { timeout: 40_000 }, () => {
  it("shows a document as a file item and gives its text only when the app asks for it", async () => {
    const ownerId = await ownerInWarsaw(588_006);
    const delivery = await withSinks(ownerId, (sinks) =>
      mobileChannelOf(sinks).sendDocument(detailsDocument)
    );
    const app = await deviceClient(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(delivery._tag).toBe("Confirmed");
    expect(shownOf(page.items)).toEqual([
      ["BillyDocument", "app", "approval-1.txt"],
    ]);
    expect(JSON.stringify(page)).not.toContain("set_schedule");
    const [item] = page.items;
    expect(item?.itemId).toBeDefined();
    expect(await app.readDocument(item?.itemId ?? "")).toEqual({
      _tag: "Document",
      itemId: item?.itemId,
      filename: "approval-1.txt",
      text: detailsDocument.text,
    });
    expect(await app.readDocument("no-such-item")).toEqual({
      _tag: "NoDocument",
      itemId: "no-such-item",
    });
    app.socket.close();
  });

  it("shows a picture with its caption and gives its bytes only when the app asks for it", async () => {
    const ownerId = await ownerInWarsaw(588_008);
    const bytes = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);
    const picture = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(
          Files.use((files) =>
            files
              .keepJobPicture({
                jobId: "job-1",
                sourceEventId: "job-1:1:browser:1",
                name: "Screenshot of flats.test",
                caption: "Source: https://flats.test/list",
                bytes,
              })
              .pipe(Effect.map(Option.getOrUndefined))
          )
        )
    );
    await withSinks(ownerId, (sinks) =>
      mobileChannelOf(sinks).sendPicture({
        conversationId: "app",
        fileId: picture?.fileId ?? "",
        name: "Screenshot of flats.test",
        caption: "Source: https://flats.test/list",
        mediaType: "image/jpeg",
        bytes,
      })
    );
    const app = await deviceClient(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });
    const [item] = page.items;

    expect(item).toMatchObject({
      _tag: "BillyDocument",
      filename: "Screenshot of flats.test.jpg",
      caption: "Source: https://flats.test/list",
    });
    expect(await app.readDocument(item?.itemId ?? "")).toEqual({
      _tag: "Document",
      itemId: item?.itemId,
      filename: "Screenshot of flats.test.jpg",
      text: "",
      base64: "/9j/2Q==",
    });
    app.socket.close();
  });

  it("stores a document that Telegram confirmed and none that failed, and quotes it by its file name", async () => {
    const ownerId = await ownerInWarsaw(588_007);
    await withSinks(ownerId, (sinks) =>
      Effect.all([
        recordedInTranscript(failingTelegram)(sinks).sendDocument({
          ...detailsDocument,
          filename: "failed.txt",
        }),
        recordedInTranscript(confirmingTelegram)(sinks).sendDocument(
          detailsDocument
        ),
      ])
    );
    const app = await deviceClient(ownerId);
    const documentPage = await app.read({ _tag: "ReadNewest" });
    const [document] = documentPage.items;
    expect(document).toMatchObject({
      _tag: "BillyDocument",
      channel: "telegram",
      filename: "approval-1.txt",
    });
    const documentId =
      document?._tag === "BillyDocument" ? document.channelMessageId : "";
    await telegramWebhook(
      textUpdate({
        fromUserId: 588_007,
        text: "what is this?",
        replyToMessageId: Number(documentId),
      })
    );
    await waitForInboxDone(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(JSON.stringify(shownOf(page.items))).not.toContain("failed.txt");
    expect(itemWithText(page.items, "what is this?")).toMatchObject({
      repliedTo: {
        channelMessageId: documentId,
        quoted: { from: "Billy", excerpt: "approval-1.txt" },
      },
    });
    app.socket.close();
  });
});
