import { env } from "cloudflare:test";
import { expect, vi } from "vitest";

import type { JobWait } from "../src/background-job/job-wait.ts";
import { waitUntilToolName } from "../src/background-job/wait-until-tool.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { advanceUntil, passTime } from "./fake-clock.ts";
import { fakeJobModel, scriptJobModel } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeTelegram, scriptModel } from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import { handsOver, jobsOf } from "./job-start-flow.ts";
import type { JobStartRow } from "./job-start-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

export const inOrder = async <Item>(
  items: readonly Item[],
  work: (item: Item, index: number) => Promise<unknown>,
  index = 0
): Promise<void> => {
  const item = items[index];
  if (item !== undefined) {
    await work(item, index);
    await inOrder(items, work, index + 1);
  }
};

const hourMillis = 60 * 60 * 1000;

export const warsawTimeIn = (hours: number) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(new Date(Date.now() + hours * hourMillis))
    .replace(" ", "T");

export const waitsFor = (
  hours: number,
  extra: { readonly notepad?: string; readonly watchId?: string } = {}
): ScriptedJobStep => ({
  callTool: waitUntilToolName,
  input: { notepad: "half", until: warsawTimeIn(hours), ...extra },
});

export const hoursPass = (hours: number) => {
  vi.setSystemTime(Date.now() + hours * hourMillis);
};

export const tellsOwner = async (
  userId: number,
  text: string,
  steps: Parameters<typeof scriptModel>[0]
) => {
  const sent = fakeTelegram.sent.length;
  scriptModel(steps);
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await advanceUntil(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sent)
  );
};

export const startsChatJob = async (
  userId: number,
  text: string,
  steps: readonly ScriptedJobStep[]
) => {
  scriptJobModel(steps);
  await tellsOwner(userId, text, [handsOver, { say: "I am on it." }]);
};

export interface WaitingJobRow extends JobStartRow {
  workflow_instance_id: string;
  notepad: string | null;
  runner_number: number;
  runner_due_at: string | null;
  own_accounts_read: string;
  record_ids: string;
  ended_at: string | null;
  instance_deleted_at: string | null;
  wait: string | null;
}

export const jobRowsOf = async (ownerId: string) =>
  (await jobsOf(ownerId)) as WaitingJobRow[];

export const jobRowAt = async (ownerId: string, index = 0) => {
  const rows = await jobRowsOf(ownerId);
  const row = rows.at(index);
  if (row === undefined) {
    throw new Error("The job is not there");
  }
  return row;
};

export const waitOf = ({ wait }: Pick<WaitingJobRow, "wait">) =>
  wait === null ? undefined : (JSON.parse(wait) as JobWait);

export const instanceStatusOf = async (runnerId: string) => {
  try {
    const instance = await env.BACKGROUND_JOBS.get(runnerId);
    const { status } = await instance.status();
    return status as string;
  } catch {
    return "missing";
  }
};

export const jobWaits = (ownerId: string, index = 0, runnerNumber = 0) =>
  advanceUntil(async () => {
    const row = await jobRowAt(ownerId, index);
    expect(row.runner_number).toBe(runnerNumber);
    expect(row.status).toBe("running");
    expect(waitOf(row)).toMatchObject({ until: expect.any(String) });
    expect(waitOf(row)?.ended).toBeUndefined();
    expect(await instanceStatusOf(row.workflow_instance_id)).toBe("complete");
    return row;
  });

export const jobEndsAs = (ownerId: string, status: string, index = 0) =>
  advanceUntil(async () => {
    const row = await jobRowAt(ownerId, index);
    expect(row.status).toBe(status);
    return row;
  });

export const deletesInstance = async (runnerId: string) => {
  const instance = await env.BACKGROUND_JOBS.get(runnerId);
  await instance.delete();
  expect(await instanceStatusOf(runnerId)).toBe("missing");
};

export const jobStepsOf = async (ownerId: string) => {
  const traces = await rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces ORDER BY sequence"
  );
  return traces
    .map(
      ({ record }) =>
        JSON.parse(record) as { task: string; stepNumber?: number }
    )
    .flatMap(({ task, stepNumber }) =>
      task === "job_turn" && stepNumber !== undefined ? [stepNumber] : []
    );
};

export const jobPromptAt = (index: number) =>
  JSON.stringify(fakeJobModel.doGenerateCalls.at(index)?.prompt ?? []);

export const awakeOwner = ownerInWarsaw;

export const watchIdOf = async (ownerId: string) => {
  const [row] = await rowsOf<{ trigger_id: string }>(
    ownerId,
    "SELECT trigger_id FROM triggers"
  );
  return row?.trigger_id ?? "";
};

export const capturesInvoice = async (
  userId: number,
  text: string,
  after: Parameters<typeof scriptModel>[0]
) => {
  await passTime(1000);
  await tellsOwner(userId, `note: ${text}`, [
    { callTool: captureNoteToolName, input: { text } },
    { say: "Noted." },
    ...after,
  ]);
};
