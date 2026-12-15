import type { ClientFrame, ServerFrame } from "@repo/contracts/device-socket";
import {
  clientFrameText,
  serverFrameOfText,
} from "@repo/contracts/device-socket";
import type {
  PageFrame,
  PageRead,
  TranscriptCursor,
} from "@repo/contracts/transcript";
import { runInDurableObject } from "cloudflare:test";
import { DateTime, Option } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { agentOf, newClientMessageId, waitFor } from "./device-client.ts";
import { newCode, openSocket, pair } from "./device-requests.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { quietHoursLaterToday } from "./quiet-hours-setup.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const ownerWithBrief = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  scriptModel([
    {
      callTool: settingsToolName,
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
    },
    { say: "Done" },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "I live in Warsaw" })
  );
  await waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(quietHoursLaterToday("Europe/Warsaw"))
  );
  return ownerId;
};

const fireBrief = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance, state) => {
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE set_by = 'agent' AND text = ?",
      DateTime.formatIso(
        DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })
      ),
      briefPrompt
    );
    return instance.fireDueSchedules();
  });

const appOf = async (device: Awaited<ReturnType<typeof pair>>) => {
  const { socket, connected } = await openSocket(device);
  const frames: ServerFrame[] = [];
  socket.addEventListener("message", (event) => {
    Option.map(serverFrameOfText(event.data), (frame) => frames.push(frame));
  });
  await connected;

  const answerTo = async (frame: ClientFrame, tag: ServerFrame["_tag"]) => {
    const after = frames.length;
    socket.send(clientFrameText(frame));
    let answer: ServerFrame | undefined;
    await waitFor(() => {
      answer = frames.slice(after).find(({ _tag }) => _tag === tag);
      expect(answer).toBeDefined();
    });
    return answer;
  };

  const read = async (pageRead: PageRead) =>
    (await answerTo(pageRead, "Page")) as PageFrame;

  return { socket, answerTo, read };
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeApp.useMobileChannel();
});

describe("missed messages in the app", { timeout: 40_000 }, () => {
  it("shows a Proactive Message that went to Telegram while the app was closed in a sync from the stored cursor", async () => {
    const ownerId = await ownerWithBrief(584_001);
    const device = await pair(await newCode(ownerId));
    const before = await appOf(device);
    scriptModel([{ say: "Noted." }]);
    await before.answerTo(
      {
        _tag: "SendText",
        clientMessageId: newClientMessageId(),
        text: "remember the dentist",
      },
      "TextStored"
    );
    let storedCursor: TranscriptCursor | undefined;
    await waitFor(async () => {
      const newest = await before.read({ _tag: "ReadNewest" });
      expect(newest.items.at(-1)).toMatchObject({
        _tag: "BillyText",
        channel: "app",
        text: "Noted.",
      });
      storedCursor = newest.items.at(-1)?.cursor;
    });
    before.socket.close();
    if (storedCursor === undefined) {
      throw new Error("The app stored no cursor");
    }

    scriptModel([{ say: "Good morning. The dentist is at 10." }]);
    await fireBrief(ownerId);
    await waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));
    const after = await appOf(device);
    const missed = await after.read({
      _tag: "ReadAfter",
      cursor: storedCursor,
    });

    expect(
      missed.items.map((item) =>
        item._tag === "BillyText" ? [item.channel, item.text] : item._tag
      )
    ).toEqual([["telegram", "Good morning. The dentist is at 10."]]);
    expect(missed.hasMore).toBe(false);
    after.socket.close();
  });
});
