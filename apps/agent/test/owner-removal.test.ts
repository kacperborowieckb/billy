import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { DeviceCredential } from "@repo/contracts/device-socket";
import {
  createExecutionContext,
  createScheduledController,
  env,
  runInDurableObject,
} from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { waitUntilToolName } from "../src/background-job/wait-until-tool.ts";
import type {
  InviteList,
  RemovedFriend,
} from "../src/edge/operator-contract.ts";
import { ownerObjectPrefixOf } from "../src/file/file-object-key.ts";
import { Files } from "../src/file/files.ts";
import worker from "../src/index.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { storageManifest } from "../src/storage-manifest/storage-manifest.ts";
import { agentOf, rowsOf } from "./device-client.ts";
import { newCode, openSocket, pair, socketRequest } from "./device-requests.ts";
import { everyToolSet } from "./every-tool-set.ts";
import {
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import { runningMachineOf } from "./fake-machine.ts";
import { fakeTelegram, holdModel, resetFakes, scriptModel } from "./fakes.ts";
import { firesTask } from "./job-start-flow.ts";
import { keptPhoto } from "./kept-files.ts";
import {
  connectedOwner,
  hubOf,
  ownerWhoWroteToTheAgent,
} from "./mcp-oauth-flow.ts";
import { ownerInWarsaw, seedNoteAndReminder } from "./owner-with-data.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";
import { seedEntry } from "./work-log-flow.ts";

const removedText = "Alex ended your access, your data is deleted in 30 days";
const removalPeriodMillis = 30 * 24 * 60 * 60 * 1000;
const reminderText = "Water the plants";
const policyViolation = 1008;
const slowTest = 60_000;

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const friendWho = async (ownerId: string, friendLabel = "Robin") => {
  const inviteId = crypto.randomUUID();
  await env.DIRECTORY.prepare(
    "INSERT INTO invites (invite_id, code_hash, friend_label, inviter_name, created_at, expires_at, joined_at, owner_id) VALUES (?, ?, ?, 'Alex', '2026-12-01', '2026-12-08', '2026-12-02', ?)"
  )
    .bind(inviteId, crypto.randomUUID(), friendLabel, ownerId)
    .run();
  return inviteId;
};

const joinedFriend = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  return { ownerId, inviteId: await friendWho(ownerId) };
};

const operatorPost = (
  path: "remove" | "undo-removal",
  inviteId: string,
  token: string = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request(`https://agent.test/operator/invites/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ inviteId }),
    })
  );

const remove = async (inviteId: string) => {
  const response = await operatorPost("remove", inviteId);
  expect(response.status).toBe(200);
  return response.json<RemovedFriend>();
};

const undo = async (inviteId: string) => {
  const response = await operatorPost("undo-removal", inviteId);
  expect(response.status).toBe(200);
};

const listedInvite = async (inviteId: string) => {
  const response = await sendToEdge(
    new Request("https://agent.test/operator/invites", {
      headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}` },
    })
  );
  const { invites } = await response.json<InviteList>();
  return invites.find((listed) => listed.inviteId === inviteId);
};

const runDeletionAt = (millis: number, workerEnv: Env = env) =>
  worker.scheduled(
    createScheduledController({ scheduledTime: millis, cron: "23 * * * *" }),
    workerEnv,
    createExecutionContext()
  );

const runDeletionAfterPeriod = (workerEnv?: Env) =>
  runDeletionAt(Date.now() + removalPeriodMillis + 60_000, workerEnv);

const sentTo = (telegramUserId: number) =>
  fakeTelegram.sent
    .filter(({ body }) => body.chat_id === telegramUserId)
    .map(({ body }) => body.text);

const say = (telegramUserId: number, text: string) =>
  telegramWebhook(textUpdate({ fromUserId: telegramUserId, text }));

const remindIn = async (ownerId: string, seconds: number) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Schedules.pipe(
        Effect.flatMap((schedules) =>
          schedules.set({
            action: { _tag: "SendText", text: reminderText },
            setBy: "owner",
            dueAt: DateTime.add(DateTime.nowUnsafe(), { seconds }),
            sourceEventId: "seed-due-reminder",
          })
        )
      )
    )
  );

const connectStatusOf = async (device: DeviceCredential) => {
  const response = await socketRequest(deviceAuthorizationOf(device));
  response.webSocket?.accept();
  response.webSocket?.close();
  return response.status;
};

const keepPhoto = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Files.pipe(Effect.flatMap((files) => files.keep(keptPhoto)))
    )
  );

const objectKeysOf = async (ownerId: string) => {
  const { objects } = await env.FILES.list({
    prefix: ownerObjectPrefixOf(OwnerIdSchema.make(ownerId)),
  });
  return objects.map(({ key }) => key);
};

const directoryTablesWithOwner = storageManifest.flatMap(({ store, scope }) =>
  store.kind === "table" &&
  store.database === "directory" &&
  scope.kind === "owner-column"
    ? [{ table: store.name, column: scope.column }]
    : []
);

const directoryTablesHolding = async (ownerId: string) => {
  const counted = await Promise.all(
    directoryTablesWithOwner.map(async ({ table, column }) => ({
      table,
      row: await env.DIRECTORY.prepare(
        `SELECT 1 FROM "${table}" WHERE "${column}" = ?`
      )
        .bind(ownerId)
        .first(),
    }))
  );
  return counted.filter(({ row }) => row !== null).map(({ table }) => table);
};

const hubKeysOf = (ownerId: string) =>
  runInDurableObject(hubOf(ownerId), async (_, { storage }) => {
    const stored = await storage.list();
    return [...stored.keys()];
  });

const agentStorageOf = (ownerId: string) =>
  runInDurableObject(
    env.PERSONAL_AGENT.getByName(ownerId),
    async (_, { storage }) => ({
      tables: storage.sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master ORDER BY name")
        .toArray(),
      values: [...(await storage.list())],
      alarm: await storage.getAlarm(),
    })
  );

beforeEach(() => {
  resetFakes();
  resetJobModel();
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
    fakeTelegram.fetch(new Request(input, init))
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("The Operator removes a friend", () => {
  it("sends the fixed text once, sets the deletion for 30 days later, and answers no message", async () => {
    const { inviteId } = await joinedFriend(301_001);
    const before = Date.now();

    const removed = await remove(inviteId);
    const again = await remove(inviteId);
    await say(301_001, "hello?");

    expect(removed).toMatchObject({
      friendLabel: "Robin",
      removalText: "sent",
    });
    expect(Date.parse(removed.deleteAt) - before).toBeGreaterThanOrEqual(
      removalPeriodMillis
    );
    expect(again).toEqual({ ...removed, removalText: "sent_before" });
    expect(await listedInvite(inviteId)).toMatchObject({
      state: "removed",
      removal: { deleteAt: removed.deleteAt, failedAttempts: 0 },
    });
    expect(sentTo(301_001)).toEqual([removedText]);
  });

  it("removes only an Owner who joined with an invite", async () => {
    const operatorOwnerId = await addOwner(301_002);
    const waiting = crypto.randomUUID();
    await env.DIRECTORY.prepare(
      "INSERT INTO invites (invite_id, code_hash, friend_label, inviter_name, created_at, expires_at) VALUES (?, ?, 'Sam', 'Alex', '2026-12-01', '2099-12-08')"
    )
      .bind(waiting, crypto.randomUUID())
      .run();

    const statuses = await Promise.all(
      [operatorOwnerId, "unknown", waiting].map(async (inviteId) => {
        const response = await operatorPost("remove", inviteId);
        return response.status;
      })
    );

    expect(statuses).toEqual([404, 404, 409]);
    expect(await directoryTablesHolding(operatorOwnerId)).toEqual([
      "owners",
      "channel_identities",
    ]);
  });

  it("refuses a request with no Operator token", async () => {
    const { inviteId } = await joinedFriend(301_003);

    const removal = await operatorPost("remove", inviteId, "wrong");
    const undone = await operatorPost("undo-removal", inviteId, "wrong");

    expect([removal.status, undone.status]).toEqual([401, 401]);
    expect(await listedInvite(inviteId)).toMatchObject({ state: "joined" });
  });

  it("gives Billy's chat no tool for it", async () => {
    const names = Object.values(await everyToolSet()).flatMap(Object.keys);

    expect(names.filter((name) => /remov|invite|owner/iu.test(name))).toEqual(
      []
    );
  });
});

describe("A removed friend", () => {
  it(
    "gets no due Reminder, and gets it after the undo",
    async () => {
      const ownerId = await ownerWhoWroteToTheAgent(302_001);
      const inviteId = await friendWho(ownerId);
      await remindIn(ownerId, 2);

      await remove(inviteId);
      await scheduler.wait(4000);
      expect(sentTo(302_001)).toEqual(["Hello.", removedText]);

      await undo(inviteId);
      await waitFor(() =>
        expect(sentTo(302_001)).toEqual([
          "Hello.",
          removedText,
          expect.stringContaining(reminderText),
        ])
      );
      expect(await listedInvite(inviteId)).toMatchObject({ state: "joined" });
    },
    slowTest
  );

  it(
    "gets no reply of a Turn that runs at the removal, and gets it after the undo",
    async () => {
      const { inviteId } = await joinedFriend(302_002);
      scriptModel([{ say: "Too late." }, { say: "Here I am." }]);
      const release = holdModel();
      await say(302_002, "Are you there?");
      await waitFor(() => expect(fakeTelegram.chatActions).not.toEqual([]));

      await remove(inviteId);
      release();
      await scheduler.wait(2000);
      expect(sentTo(302_002)).toEqual([removedText]);

      await undo(inviteId);
      await waitFor(() => expect(sentTo(302_002)).toHaveLength(2));
    },
    slowTest
  );

  it(
    "gets no result of a Background Job that runs at the removal",
    async () => {
      const { ownerId, inviteId } = await joinedFriend(302_003);
      const releaseJob = holdJobModel();
      scriptJobModel([
        { callTool: finishJobToolName, input: { result: "Too late." } },
      ]);
      scriptModel([
        { callTool: startBackgroundJobToolName, input: {} },
        { say: "On it." },
      ]);
      await say(302_003, "Research flights for May");
      await waitFor(() => expect(sentTo(302_003)).toEqual(["On it."]));

      await remove(inviteId);
      releaseJob();
      await scheduler.wait(2000);

      expect(sentTo(302_003)).toEqual(["On it.", removedText]);
      expect(
        await rowsOf(ownerId, "SELECT status FROM background_jobs")
      ).toEqual([{ status: "stopped" }]);
    },
    slowTest
  );

  it("loses the access of a Device, and gets it back after the undo", async () => {
    const { ownerId, inviteId } = await joinedFriend(302_004);
    const device = await pair(await newCode(ownerId));
    const { socket, connected } = await openSocket(device);
    await connected;
    const frames: string[] = [];
    socket.addEventListener("message", ({ data }) => {
      frames.push(String(data));
    });
    const closed = Promise.withResolvers<number>();
    socket.addEventListener("close", ({ code }) => closed.resolve(code));

    await remove(inviteId);

    expect(await closed.promise).toBe(policyViolation);
    expect(frames).toEqual([]);
    expect(await connectStatusOf(device)).toBe(403);

    await undo(inviteId);
    expect(await connectStatusOf(device)).toBe(101);
  });

  it("gets the text again when the Operator removes them again", async () => {
    const { inviteId } = await joinedFriend(302_005);

    await remove(inviteId);
    await undo(inviteId);
    await undo(inviteId);
    await remove(inviteId);

    expect(sentTo(302_005)).toEqual([removedText, removedText]);
  });
});

const friendWithData = async () => {
  const { ownerId, telegramUserId } = await connectedOwner();
  const inviteId = await friendWho(ownerId);
  await seedNoteAndReminder(ownerId);
  await keepPhoto(ownerId);
  await pair(await newCode(ownerId));
  await newCode(ownerId);
  return { ownerId, telegramUserId, inviteId };
};

describe("The deletion after 30 days", () => {
  it(
    "deletes the data of the friend from every store and keeps another Owner",
    async () => {
      const friend = await friendWithData();
      resetFakes();
      const other = await friendWithData();
      const otherNotes = await rowsOf(other.ownerId, "SELECT * FROM notes");
      const otherHubKeys = await hubKeysOf(other.ownerId);
      const otherObjects = await objectKeysOf(other.ownerId);
      const otherTables = await directoryTablesHolding(other.ownerId);
      const machine = runningMachineOf(friend.ownerId);
      const otherMachine = runningMachineOf(other.ownerId);
      const { deleteAt } = await remove(friend.inviteId);

      await runDeletionAt(Date.parse(deleteAt) - 1000);
      expect(await rowsOf(friend.ownerId, "SELECT * FROM notes")).toHaveLength(
        1
      );
      expect(await listedInvite(friend.inviteId)).toMatchObject({
        state: "removed",
      });

      await runDeletionAt(Date.parse(deleteAt));

      expect(await directoryTablesHolding(friend.ownerId)).toEqual([]);
      expect(await objectKeysOf(friend.ownerId)).toEqual([]);
      expect(await hubKeysOf(friend.ownerId)).toEqual([]);
      expect(await agentStorageOf(friend.ownerId)).toEqual(
        await agentStorageOf("an-agent-that-never-ran")
      );
      expect(await listedInvite(friend.inviteId)).toBeUndefined();
      expect(machine.running).toBe(false);

      expect(otherMachine.running).toBe(true);
      expect(await rowsOf(other.ownerId, "SELECT * FROM notes")).toEqual(
        otherNotes
      );
      expect(await hubKeysOf(other.ownerId)).toEqual(otherHubKeys);
      expect(await objectKeysOf(other.ownerId)).toEqual(otherObjects);
      expect(await directoryTablesHolding(other.ownerId)).toEqual(otherTables);
    },
    slowTest
  );

  it(
    "shows a failed deletion to the Operator, refuses an undo, and tries again",
    async () => {
      const friend = await friendWithData();
      await remove(friend.inviteId);
      const brokenFiles = {
        list: () => Promise.reject(new Error("R2 is down")),
        delete: () => Promise.reject(new Error("R2 is down")),
      } as unknown as R2Bucket;

      await runDeletionAfterPeriod({ ...env, FILES: brokenFiles });

      expect(await listedInvite(friend.inviteId)).toMatchObject({
        state: "removed",
        removal: { failedAttempts: 1, lastFailedStep: "files" },
      });
      const undone = await operatorPost("undo-removal", friend.inviteId);
      const removedAgain = await operatorPost("remove", friend.inviteId);
      expect([undone.status, removedAgain.status]).toEqual([409, 409]);

      await runDeletionAfterPeriod();

      expect(await directoryTablesHolding(friend.ownerId)).toEqual([]);
      expect(await objectKeysOf(friend.ownerId)).toEqual([]);
    },
    slowTest
  );

  it(
    "stays open while the Owner Computer does not stop, and destroys it at the next try",
    async () => {
      const friend = await friendWithData();
      const machine = runningMachineOf(friend.ownerId);
      machine.stops = false;
      await remove(friend.inviteId);

      await runDeletionAfterPeriod();
      expect(await listedInvite(friend.inviteId)).toMatchObject({
        state: "removed",
        removal: { failedAttempts: 1, lastFailedStep: "personal_agent" },
      });

      machine.stops = true;
      await runDeletionAfterPeriod();
      expect(machine.running).toBe(false);
      expect(await listedInvite(friend.inviteId)).toBeUndefined();
    },
    slowTest
  );

  it(
    "stops the job of a Scheduled Task and deletes its Work Log",
    async () => {
      const { ownerId, inviteId } = await joinedFriend(303_010);
      const releaseJob = holdJobModel();
      scriptJobModel([
        { callTool: finishJobToolName, input: { result: "Too late." } },
      ]);
      scriptModel([
        { say: "Hello." },
        { callTool: startBackgroundJobToolName, input: {} },
      ]);
      await say(303_010, "hello");
      await waitFor(() => expect(sentTo(303_010)).toEqual(["Hello."]));
      const scheduleId = await firesTask(ownerId, "Look for a flat", {
        repeats: true,
      });
      await seedEntry(
        ownerId,
        { kind: "schedule", id: scheduleId },
        { kind: "found", text: "Flat A" }
      );
      await waitFor(async () =>
        expect(
          await rowsOf(ownerId, "SELECT status FROM background_jobs")
        ).toEqual([{ status: "running" }])
      );

      await remove(inviteId);
      releaseJob();
      await scheduler.wait(2000);
      expect(
        await rowsOf(ownerId, "SELECT status FROM background_jobs")
      ).toEqual([{ status: "stopped" }]);
      expect(sentTo(303_010)).toEqual(["Hello.", removedText]);
      await runDeletionAfterPeriod();

      expect(await agentStorageOf(ownerId)).toEqual(
        await agentStorageOf("an-agent-that-never-ran")
      );
    },
    slowTest
  );

  it(
    "ends the Wait of a job, and nothing goes on after it",
    async () => {
      const ownerId = await ownerInWarsaw(303_011);
      const inviteId = await friendWho(ownerId);
      scriptJobModel([
        {
          callTool: waitUntilToolName,
          input: { notepad: "half", until: "2099-01-01T10:00" },
        },
        { callTool: finishJobToolName, input: { result: "Too late." } },
      ]);
      scriptModel([
        { callTool: startBackgroundJobToolName, input: {} },
        { say: "I am on it." },
      ]);
      await say(303_011, "Look for a flat");
      const jobRows = () =>
        rowsOf(
          ownerId,
          "SELECT status, wait IS NOT NULL AS waits FROM background_jobs"
        );
      await waitFor(async () =>
        expect(await jobRows()).toEqual([{ status: "running", waits: 1 }])
      );

      await remove(inviteId);
      expect(await jobRows()).toEqual([{ status: "stopped", waits: 1 }]);
      await runDeletionAfterPeriod();

      expect(fakeJobModel.doGenerateCalls).toHaveLength(1);
      expect(sentTo(303_011)).toEqual(["I am on it.", removedText]);
      expect(await agentStorageOf(ownerId)).toEqual(
        await agentStorageOf("an-agent-that-never-ran")
      );
    },
    slowTest
  );

  it("does not delete a friend after the undo", async () => {
    const { ownerId, inviteId } = await joinedFriend(303_003);
    await seedNoteAndReminder(ownerId);
    await remove(inviteId);
    await undo(inviteId);

    await runDeletionAfterPeriod();

    expect(await rowsOf(ownerId, "SELECT * FROM notes")).toHaveLength(1);
    expect(await listedInvite(inviteId)).toMatchObject({
      state: "joined",
      removal: null,
    });
  });
});
