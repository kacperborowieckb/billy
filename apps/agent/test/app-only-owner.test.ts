import { clientFrameText } from "@repo/contracts/device-socket";
import { clientMessageIdOf } from "@repo/contracts/transcript";
import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { newCode, openSocket, pair } from "./device-requests.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { quietHoursLaterToday } from "./quiet-hours-setup.ts";
import { sendToEdge } from "./telegram-requests.ts";

interface TranscriptRow extends Record<string, SqlStorageValue> {
  kind: string;
  channel: string;
  text: string;
}

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const transcriptOf = async (ownerId: string) => {
  const rows = await rowsOf<TranscriptRow>(
    ownerId,
    "SELECT kind, channel, text FROM display_transcript_items ORDER BY cursor"
  );
  return rows.map(({ kind, channel, text }) => [kind, channel, text]);
};

const waitForInboxDone = (ownerId: string) =>
  vi.waitFor(
    async () => {
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([]);
    },
    { timeout: 10_000 }
  );

const addAppOnlyOwner = async () => {
  const response = await sendToEdge(
    new Request("https://agent.test/operator/owners", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPERATOR_TOKEN}`,
      },
      body: JSON.stringify({}),
    })
  );
  expect(response.status).toBe(201);
  return response.json<{ ownerId: string; channelIdentity: string | null }>();
};

const appDevice = async (ownerId: string) => {
  const device = await pair(await newCode(ownerId));
  const { socket, connected } = await openSocket(device);
  const sendText = (text: string) => {
    socket.send(
      clientFrameText({
        _tag: "SendText",
        clientMessageId: clientMessageIdOf(
          Date.now(),
          crypto.getRandomValues(new Uint8Array(10))
        ),
        text,
      })
    );
  };
  return { socket, connected: await connected, sendText };
};

const appOnlyOwnerInWarsaw = async () => {
  const { ownerId } = await addAppOnlyOwner();
  const app = await appDevice(ownerId);
  scriptModel([
    { callTool: setTimeZoneToolName, input: { timeZone: "Europe/Warsaw" } },
    { say: "Done" },
  ]);
  app.sendText("I live in Warsaw");
  await vi.waitFor(async () =>
    expect(await transcriptOf(ownerId)).toContainEqual([
      "BillyText",
      "app",
      "Done",
    ])
  );
  await waitForInboxDone(ownerId);
  return { ownerId, app };
};

const fireDueSchedules = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );

beforeEach(() => {
  resetFakes();
  fakeApp.useMobileChannel();
});

describe("an Owner with only the app", { timeout: 40_000 }, () => {
  it("is added with no Channel Identity, pairs a Device, and gets the answer in the app", async () => {
    const added = await addAppOnlyOwner();
    const identities = await env.DIRECTORY.prepare(
      "SELECT channel_identity FROM channel_identities WHERE owner_id = ?"
    )
      .bind(added.ownerId)
      .all();
    expect(added.channelIdentity).toBeNull();
    expect(identities.results).toEqual([]);

    const app = await appDevice(added.ownerId);
    app.sendText("hello from the app");

    await vi.waitFor(async () =>
      expect(await transcriptOf(added.ownerId)).toEqual([
        ["OwnerText", "app", "hello from the app"],
        ["BillyText", "app", "You said: hello from the app"],
      ])
    );
    expect(app.connected).toMatchObject({ earlierMessagesInTelegram: false });
    expect(fakeTelegram.sent).toEqual([]);
    app.socket.close();
  });

  it("keeps a Proactive Message in the Display transcript and sends nothing to Telegram", async () => {
    const { ownerId, app } = await appOnlyOwnerInWarsaw();
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(quietHoursLaterToday("Europe/Warsaw"))
    );
    scriptModel([{ say: "Good morning. Your day is free." }]);
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec(
        "UPDATE schedules SET next_due_at = ? WHERE set_by = 'agent'",
        DateTime.formatIso(
          DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })
        )
      );
    });

    await fireDueSchedules(ownerId);

    await vi.waitFor(async () =>
      expect(
        await rowsOf(ownerId, "SELECT event_id FROM proactive_messages")
      ).toHaveLength(1)
    );
    expect(await transcriptOf(ownerId)).toContainEqual([
      "BillyText",
      "app",
      "Good morning. Your day is free.",
    ]);
    expect(fakeTelegram.sent).toEqual([]);
    app.socket.close();
  });

  it("keeps a Reminder in the Display transcript and sends nothing to Telegram", async () => {
    const { ownerId, app } = await appOnlyOwnerInWarsaw();
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        Schedules.pipe(
          Effect.flatMap((schedules) =>
            schedules.set({
              action: { _tag: "SendText", text: "Call the dentist" },
              setBy: "owner",
              dueAt: DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 }),
              sourceEventId: "seed-reminder",
            })
          )
        )
      )
    );

    await fireDueSchedules(ownerId);

    await vi.waitFor(async () =>
      expect(await transcriptOf(ownerId)).toContainEqual([
        "BillyText",
        "app",
        "Call the dentist",
      ])
    );
    expect(fakeTelegram.sent).toEqual([]);
    app.socket.close();
  });
});
