import type { TranscriptItem } from "@repo/contracts/transcript";
import { runInDurableObject } from "cloudflare:test";
import { Effect, Option } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { mobileChannelOf } from "../src/channels/app/mobile-channel.ts";
import type { Channel } from "../src/channels/channel.ts";
import { recordedInTranscript } from "../src/channels/transcript-recorded-channel.ts";
import { DisplayTranscript } from "../src/display-transcript/display-transcript.ts";
import type { TranscriptSinks } from "../src/display-transcript/transcript-sinks.ts";
import { Files } from "../src/file/files.ts";
import {
  agentOf,
  deviceClient,
  newClientMessageId,
  rowsOf,
  shownOf,
  waitForInboxDone,
} from "./device-client.ts";
import { fakeApp, fakeAppChannel } from "./fake-app-channel.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeReplyPrefix, resetFakes } from "./fakes.ts";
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

const itemWithText = (items: readonly TranscriptItem[], text: string) =>
  items.find(
    (item) =>
      (item._tag === "OwnerText" || item._tag === "BillyText") &&
      item.text === text
  );

const detailsDocument = {
  conversationId: "app",
  filename: "approval-1.txt",
  text: '{\n  "tool": "schedules"\n}',
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeApp.useMobileChannel();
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
    expect(JSON.stringify(page)).not.toContain("schedules");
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
