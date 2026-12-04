import type { ClientFrame, ServerFrame } from "@repo/contracts/device-socket";
import {
  clientFrameText,
  serverFrameOfText,
} from "@repo/contracts/device-socket";
import {
  clientMessageIdOf,
  transcriptPageSize,
} from "@repo/contracts/transcript";
import type {
  ClientMessageId,
  PageFrame,
  PageRead,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Option } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mobileChannelOf } from "../src/channels/app/mobile-channel.ts";
import type { Channel } from "../src/channels/channel.ts";
import { recordedInTranscript } from "../src/channels/transcript-recorded-channel.ts";
import {
  DisplayTranscript,
  inTranscriptTurn,
} from "../src/display-transcript/display-transcript.ts";
import type { JournalRecord } from "../src/journal/journal-record.ts";
import { Journal } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { connectPhoneToolName } from "../src/pairing/connect-phone-tool-name.ts";
import { pairingEdgePath } from "../src/pairing/pairing-edge-path.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { newCode, openSocket, pair } from "./device-requests.ts";
import { fakeApp, fakeAppChannel } from "./fake-app-channel.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const waitFor = (check: () => unknown) =>
  vi.waitFor(check, { timeout: 10_000 });

const waitForInboxDone = (ownerId: string) =>
  waitFor(async () => {
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([]);
  });

let clientMessageCount = 0;

const newClientMessageId = (): ClientMessageId => {
  clientMessageCount += 1;
  return clientMessageIdOf(
    Date.now() + clientMessageCount,
    crypto.getRandomValues(new Uint8Array(10))
  );
};

const deviceClient = async (ownerId: string) => {
  const device = await pair(await newCode(ownerId));
  const { socket, connected } = await openSocket(device);
  const frames: ServerFrame[] = [];
  socket.addEventListener("message", (event) => {
    Option.map(serverFrameOfText(event.data), (frame) => frames.push(frame));
  });
  await connected;

  const send = (frame: ClientFrame) => {
    socket.send(clientFrameText(frame));
  };

  const nextFrameWhere = async <Frame extends ServerFrame>(
    isWanted: (frame: ServerFrame) => frame is Frame,
    after: number
  ) => {
    let found: Frame | undefined;
    await waitFor(() => {
      found = frames.slice(after).find(isWanted);
      expect(found).toBeDefined();
    });
    if (found === undefined) {
      throw new Error("The wanted frame did not arrive");
    }
    return found;
  };

  const sendText = (clientMessageId: ClientMessageId, text: string) => {
    const after = frames.length;
    send({ _tag: "SendText", clientMessageId, text });
    return nextFrameWhere(
      (frame): frame is Extract<ServerFrame, { _tag: "TextStored" }> =>
        frame._tag === "TextStored" &&
        frame.clientMessageId === clientMessageId,
      after
    );
  };

  const read = (pageRead: PageRead) => {
    const after = frames.length;
    send(pageRead);
    return nextFrameWhere(
      (frame): frame is PageFrame => frame._tag === "Page",
      after
    );
  };

  return { device, socket, frames, sendText, read };
};

const shownOf = (items: readonly TranscriptItem[]) =>
  items.map((item) => {
    switch (item._tag) {
      case "BillyReaction": {
        return [item._tag, item.channel, item.emoji];
      }
      case "BillyOwnerProofLink": {
        return [item._tag, item.channel, item.label, item.edgePath];
      }
      default: {
        return [item._tag, item.channel, item.text];
      }
    }
  });

const seedBillyTexts = async (ownerId: string, count: number) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      DisplayTranscript.use((transcript) =>
        Effect.forEach(
          Array.from({ length: count }, (_, index) => index),
          (index) => transcript.appendBillyText("app", `seeded ${index}`),
          { discard: true }
        )
      )
    )
  );

const readOlderUntilStart = async (
  read: (pageRead: PageRead) => Promise<PageFrame>,
  newer: readonly TranscriptItem[] = []
): Promise<readonly TranscriptItem[]> => {
  const [oldest] = newer;
  const page = await read(
    oldest === undefined
      ? { _tag: "ReadNewest" }
      : { _tag: "ReadBefore", cursor: oldest.cursor }
  );
  const items = [...page.items, ...newer];
  return page.hasMore ? readOlderUntilStart(read, items) : items;
};

const readNewerUntilEnd = async (
  read: (pageRead: PageRead) => Promise<PageFrame>,
  from: TranscriptItem,
  older: readonly TranscriptItem[] = []
): Promise<readonly TranscriptItem[]> => {
  const page = await read({ _tag: "ReadAfter", cursor: from.cursor });
  const items = [...older, ...page.items];
  const newest = page.items.at(-1);
  return page.hasMore && newest !== undefined
    ? readNewerUntilEnd(read, newest, items)
    : items;
};

const storedBeforeReset = async (
  ownerId: string,
  text: string,
  records: (eventId: string) => readonly JournalRecord[]
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* storeBeforeReset() {
        const inbox = yield* Inbox;
        const journal = yield* Journal;
        const transcript = yield* DisplayTranscript;
        const now = yield* DateTime.now;
        const clientMessageId = clientMessageIdOf(
          DateTime.toEpochMillis(now),
          crypto.getRandomValues(new Uint8Array(10))
        );
        const eventId = Option.getOrThrow(
          yield* inbox.storeEvent({
            _tag: "OwnerMessage",
            channel: "app",
            channelUpdateId: clientMessageId,
            conversationId: "app",
            channelMessageId: clientMessageId,
            text: "what is on today?",
            sentAt: DateTime.formatIso(now),
          })
        );
        for (const record of records(eventId)) {
          yield* journal.append(record);
        }
        const item = yield* transcript
          .appendBillyText("app", text)
          .pipe(inTranscriptTurn(eventId));
        return { eventId, itemId: item.itemId };
      })
    )
  );

const confirmingTelegram: Channel["Service"] = {
  ...fakeAppChannel,
  name: "telegram",
  sendWithApprovals: () =>
    Effect.succeed({
      _tag: "Confirmed",
      channelMessageId: "51",
      approvalMessages: [],
    }),
  sendOwnerProofLink: () =>
    Effect.succeed({ _tag: "Confirmed", channelMessageId: "52" }),
};

const recoverTurn = async (ownerId: string) => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runTurn()
  );
  await waitForInboxDone(ownerId);
};

const appEventStates = async (ownerId: string) => {
  const rows = await rowsOf<{ state: string }>(
    ownerId,
    "SELECT state FROM inbox_events WHERE channel = 'app'"
  );
  return rows.map(({ state }) => state);
};

const journalRecordsOf = async (ownerId: string, eventId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Journal.use((journal) => journal.readForEvent(eventId)).pipe(
        Effect.map((entries) => entries.map(({ record }) => record))
      )
    )
  );

const transcriptKinds = async (ownerId: string) => {
  const rows = await rowsOf<{ kind: string }>(
    ownerId,
    "SELECT kind FROM display_transcript_items ORDER BY cursor"
  );
  return rows.map(({ kind }) => kind);
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeApp.useMobileChannel();
});

describe("text chat in the app", { timeout: 40_000 }, () => {
  it("answers an app text in the app and a Telegram text in Telegram, and the transcript shows both in order", async () => {
    const ownerId = await ownerInWarsaw(583_001);
    const app = await deviceClient(ownerId);
    const clientMessageId = newClientMessageId();

    await app.sendText(clientMessageId, "hello from the app");
    await waitForInboxDone(ownerId);
    await telegramWebhook(textUpdate({ fromUserId: 583_001, text: "hi" }));
    await waitFor(() => {
      expect(fakeTelegram.sent).toHaveLength(1);
    });
    await waitForInboxDone(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(shownOf(page.items)).toEqual([
      ["OwnerText", "app", "hello from the app"],
      ["BillyText", "app", "You said: hello from the app"],
      ["OwnerText", "telegram", "hi"],
      ["BillyText", "telegram", "You said: hi"],
    ]);
    expect(page.items[0]).toMatchObject({ channelMessageId: clientMessageId });
    expect(page.hasMore).toBe(false);
    expect(fakeTelegram.sent.map(({ body }) => body.text)).toEqual([
      "You said: hi",
    ]);
    expect(app.frames).toContainEqual({ _tag: "Typing", afterCursor: 1 });
    expect(app.frames.map(({ _tag }) => _tag)).toContain("TranscriptChanged");
    app.socket.close();
  });

  it("makes one Event and one Turn for a message that the app sends twice with one id", async () => {
    const ownerId = await ownerInWarsaw(583_002);
    const app = await deviceClient(ownerId);
    const clientMessageId = newClientMessageId();

    await app.sendText(clientMessageId, "remind me about the dentist");
    await app.sendText(clientMessageId, "remind me about the dentist");
    await waitForInboxDone(ownerId);
    await app.sendText(clientMessageId, "remind me about the dentist");
    await waitForInboxDone(ownerId);

    expect(
      await rowsOf(
        ownerId,
        "SELECT channel_update_id FROM inbox_events WHERE channel = 'app'"
      )
    ).toEqual([{ channel_update_id: clientMessageId }]);
    expect(fakeModel.doGenerateCalls).toHaveLength(1);
    expect(
      await rowsOf(
        ownerId,
        "SELECT kind FROM display_transcript_items ORDER BY cursor"
      )
    ).toEqual([{ kind: "OwnerText" }, { kind: "BillyText" }]);
    app.socket.close();
  });

  it("loses no message when the socket frame never arrives: the next sync shows it", async () => {
    const ownerId = await ownerInWarsaw(583_003);
    const first = await deviceClient(ownerId);

    await first.sendText(newClientMessageId(), "what is on today?");
    const newestPage = await first.read({ _tag: "ReadNewest" });
    const [ownerText] = newestPage.items;
    first.socket.close();
    await waitForInboxDone(ownerId);
    const second = await deviceClient(ownerId);
    if (ownerText === undefined) {
      throw new Error("The Owner text was not stored");
    }
    const page = await second.read({
      _tag: "ReadAfter",
      cursor: ownerText.cursor,
    });

    expect(shownOf(page.items)).toEqual([
      ["BillyText", "app", "You said: what is on today?"],
    ]);
    expect(page.hasMore).toBe(false);
    second.socket.close();
  });

  it("confirms a stored text when the sync frame dies after the write, and the next sync shows it", async () => {
    const ownerId = await ownerInWarsaw(583_006);
    const sent = await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        DisplayTranscript.use((transcript) =>
          mobileChannelOf({
            transcript,
            sockets: {
              notify: () => Effect.die(new Error("The agent reset")),
            },
          }).send({ conversationId: "app", text: "Your dentist is at 10:30" })
        )
      )
    );
    const app = await deviceClient(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(sent._tag).toBe("Confirmed");
    expect(shownOf(page.items)).toEqual([
      ["BillyText", "app", "Your dentist is at 10:30"],
    ]);
    expect(page.items[0]).toMatchObject({
      channelMessageId: sent._tag === "Confirmed" ? sent.channelMessageId : "",
    });
    app.socket.close();
  });

  it("stores the part of a Telegram text that Telegram confirmed before a later part failed", async () => {
    const ownerId = await ownerInWarsaw(583_007);
    const confirmedPart = { channelMessageId: "41", text: "First part. " };
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        DisplayTranscript.use((transcript) =>
          recordedInTranscript({
            ...fakeAppChannel,
            name: "telegram",
            send: () =>
              Effect.succeed({
                _tag: "Failed",
                reason: "Part 2 of 2: Telegram could not be reached",
                mayBeInChat: true,
                confirmedPart,
              }),
          })({ transcript, sockets: { notify: () => Effect.void } }).send({
            conversationId: "1",
            text: "First part. Second part.",
          })
        )
      )
    );
    const app = await deviceClient(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(shownOf(page.items)).toEqual([
      ["BillyText", "telegram", "First part. "],
    ]);
    expect(page.items[0]).toMatchObject({ channelMessageId: "41" });
    app.socket.close();
  });

  it("settles the Turn as sent when a reset came after the app text was stored and before the send was recorded", async () => {
    const ownerId = await ownerInWarsaw(583_008);
    const text = "You said: what is on today?";
    const stored = await storedBeforeReset(ownerId, text, (eventId) => [
      { _tag: "ReplyPlanned", eventId, text },
      { _tag: "SendStarted", eventId },
    ]);

    await recoverTurn(ownerId);

    expect(fakeModel.doGenerateCalls).toEqual([]);
    expect(await appEventStates(ownerId)).toEqual(["done"]);
    const records = await journalRecordsOf(ownerId, stored.eventId);
    expect(records).toContainEqual({
      _tag: "ReplySent",
      eventId: stored.eventId,
      channelMessageId: stored.itemId,
    });
    expect(records.map(({ _tag }) => _tag)).not.toContain("TurnFailed");
    expect(await transcriptKinds(ownerId)).toEqual(["BillyText"]);
  });

  it("settles a stored failure notice as sent after a reset before its send was recorded", async () => {
    const ownerId = await ownerInWarsaw(583_009);
    const notice = "Something went wrong, and I could not answer.";
    const stored = await storedBeforeReset(ownerId, notice, (eventId) => [
      { _tag: "TurnFailed", eventId, reason: "The model call failed" },
      { _tag: "ReplyPlanned", eventId, text: notice },
      { _tag: "SendStarted", eventId },
    ]);

    await recoverTurn(ownerId);

    expect(fakeModel.doGenerateCalls).toEqual([]);
    expect(await appEventStates(ownerId)).toEqual(["failed"]);
    expect(await journalRecordsOf(ownerId, stored.eventId)).toContainEqual({
      _tag: "ReplySent",
      eventId: stored.eventId,
      channelMessageId: stored.itemId,
    });
    expect(await transcriptKinds(ownerId)).toEqual(["BillyText"]);
  });

  it("shows no typing for a message that the app sends again after its Turn", async () => {
    const ownerId = await ownerInWarsaw(583_010);
    const app = await deviceClient(ownerId);
    const clientMessageId = newClientMessageId();
    await app.sendText(clientMessageId, "buy milk");
    await waitForInboxDone(ownerId);
    const typingBefore = app.frames.filter(
      ({ _tag }) => _tag === "Typing"
    ).length;

    await app.sendText(clientMessageId, "buy milk");
    await app.read({ _tag: "ReadNewest" });

    expect(app.frames.filter(({ _tag }) => _tag === "Typing")).toHaveLength(
      typingBefore
    );
    app.socket.close();
  });

  it("stores no item for a Telegram send with Approval buttons and no text", async () => {
    const ownerId = await ownerInWarsaw(583_011);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        DisplayTranscript.use((transcript) =>
          recordedInTranscript(confirmingTelegram)({
            transcript,
            sockets: { notify: () => Effect.void },
          }).sendWithApprovals({
            conversationId: "1",
            text: "  ",
            approvals: [
              { pendingApprovalId: "approval-1", summary: "Keep the word" },
            ],
          })
        )
      )
    );

    expect(await transcriptKinds(ownerId)).toEqual([]);
  });

  it("sends the Connect your phone link as an app item after the reply of an app Turn", async () => {
    const ownerId = await ownerInWarsaw(583_012);
    const app = await deviceClient(ownerId);
    scriptModel([
      { callTool: connectPhoneToolName, input: {} },
      { say: "Tap the button below." },
    ]);

    await app.sendText(newClientMessageId(), "connect my phone");
    await waitForInboxDone(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(shownOf(page.items)).toEqual([
      ["OwnerText", "app", "connect my phone"],
      ["BillyText", "app", "Tap the button below."],
      ["BillyOwnerProofLink", "app", "Connect your phone", "/app/connect"],
    ]);
    expect(fakeTelegram.sent).toEqual([]);
    app.socket.close();
  });

  it("stores a Telegram Owner proof link as a link item that the app can open", async () => {
    const ownerId = await ownerInWarsaw(583_013);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        DisplayTranscript.use((transcript) =>
          recordedInTranscript(confirmingTelegram)({
            transcript,
            sockets: { notify: () => Effect.void },
          }).sendOwnerProofLink({
            conversationId: "1",
            text: "Connect your phone",
            label: "Connect your phone",
            edgePath: pairingEdgePath,
          })
        )
      )
    );
    const app = await deviceClient(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });

    expect(shownOf(page.items)).toEqual([
      ["BillyOwnerProofLink", "telegram", "Connect your phone", "/app/connect"],
    ]);
    app.socket.close();
  });

  it("returns each item once and in order across page edges, in both directions", async () => {
    const ownerId = await ownerInWarsaw(583_004);
    const total = transcriptPageSize * 2 + 5;
    await seedBillyTexts(ownerId, total);
    const app = await deviceClient(ownerId);

    const older = await readOlderUntilStart(app.read);
    const [oldest] = older;
    if (oldest === undefined) {
      throw new Error("The transcript was empty");
    }
    const newer = await readNewerUntilEnd(app.read, oldest);
    const seededTexts = Array.from(
      { length: total },
      (_, index) => `seeded ${index}`
    );

    expect(older.map((item) => ("text" in item ? item.text : ""))).toEqual(
      seededTexts
    );
    expect(newer.map((item) => ("text" in item ? item.text : ""))).toEqual(
      seededTexts.slice(1)
    );
    expect(new Set(older.map(({ itemId }) => itemId)).size).toBe(total);
    app.socket.close();
  });

  it("closes the socket on a text with an id that is not a UUID v7", async () => {
    const ownerId = await ownerInWarsaw(583_005);
    const app = await deviceClient(ownerId);
    // oxlint-disable-next-line promise/avoid-new
    const closed = new Promise<number>((resolve) => {
      app.socket.addEventListener("close", (event) => {
        resolve(event.code);
      });
    });

    app.socket.send(
      JSON.stringify({ _tag: "SendText", clientMessageId: "1", text: "hi" })
    );

    expect(await closed).toBe(1008);
    expect(await rowsOf(ownerId, "SELECT event_id FROM inbox_events")).toEqual(
      []
    );
  });
});
