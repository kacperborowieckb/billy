import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { urlNotFoundWithoutOwnerReason } from "../src/approval/tool-gate.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { readPageToolName } from "../src/page-read/page-read-names.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import {
  fakeBrowser,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const pendingApprovalsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec("SELECT * FROM pending_approvals").toArray()
  );

const waitForSends = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(count), {
    timeout: 10_000,
  });

const ownerInWarsaw = async (telegramUserId: number) => {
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
  await waitForSends(1);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(quietHoursAndBriefLaterToday("Europe/Warsaw"))
  );
  return ownerId;
};

const runScheduledTask = async (ownerId: string) => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        const now = yield* DateTime.now;
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt: "Tell me the ferry news" },
          setBy: "owner",
          dueAt: DateTime.subtract(now, { seconds: 5 }),
          sourceEventId: "seed-task",
        });
      })
    )
  );
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
  await waitForSends(2);
};

const read = (url: string) => ({ callTool: readPageToolName, input: { url } });

const search = (query: string) => ({
  callTool: searchWebToolName,
  input: { query },
});

const foundSearchUrl = "https://found.example/1";

const notFoundUrl = "https://found.example/1?note=locker-4417";

const deniedRead = {
  type: "execution-denied",
  reason: urlNotFoundWithoutOwnerReason,
};

const readOutputsOf = (
  prompt: (typeof fakeModel.doGenerateCalls)[number]["prompt"] | undefined
) =>
  (prompt ?? [])
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .flatMap((part) =>
      part.type === "tool-result" && part.toolName === readPageToolName
        ? [part.output]
        : []
    );

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("read_page in a Scheduled Task Turn", multiTurnTimeout, () => {
  it("reads a found URL and denies a URL that is not found, with no card", async () => {
    const ownerId = await ownerInWarsaw(828_050);
    scriptModel([
      search("ferry"),
      read(foundSearchUrl),
      read(notFoundUrl),
      { say: "The ferry leaves at 9." },
    ]);

    await runScheduledTask(ownerId);

    expect(fakeBrowser.reads).toEqual([foundSearchUrl]);
    const outputs = readOutputsOf(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(outputs.map(({ type }) => type)).toEqual(["json", deniedRead.type]);
    expect(outputs).toContainEqual(deniedRead);
    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
  });
});

describe("read_page in a Job Turn", multiTurnTimeout, () => {
  it("reads a found URL and denies a URL that is not found, with no card", async () => {
    const ownerId = await addOwner(828_051);
    scriptJobModel([
      search("ferry"),
      read(foundSearchUrl),
      read(notFoundUrl),
      { callTool: finishJobToolName, input: { result: "It leaves at 9." } },
    ]);
    scriptModel([
      { callTool: startBackgroundJobToolName, input: {} },
      { say: "I am on it." },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 828_051, text: "Find the ferry times" })
    );
    await vi.waitFor(
      () =>
        expect(fakeTelegram.sent.map((sent) => sent.body.text)).toContain(
          "It leaves at 9."
        ),
      { timeout: 20_000, interval: 50 }
    );

    expect(fakeBrowser.reads).toEqual([foundSearchUrl]);
    const outputs = readOutputsOf(fakeJobModel.doGenerateCalls.at(-1)?.prompt);
    expect(outputs.map(({ type }) => type)).toEqual(["json", deniedRead.type]);
    expect(outputs).toContainEqual(deniedRead);
    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
  });
});
