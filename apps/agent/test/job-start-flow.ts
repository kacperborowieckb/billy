import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { expect, vi } from "vitest";

import { testSitePath } from "../browser-trial/test-site/test-site.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { runScriptToolName } from "../src/code-mode/script-api.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { promptOriginOf } from "../src/schedule/prompt-origin.ts";
import type { Schedule } from "../src/schedule/schedule.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { fakeJobModel } from "./fake-job-model.ts";
import type { ScriptedCall, ScriptedJobStep } from "./fake-job-model.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import {
  agentOf,
  mcpCallOf,
  ownerWithConnection,
  say,
} from "./mcp-approval-flow.ts";
import { ringAlarm } from "./trigger-flow.ts";

export const handsOver = { callTool: startBackgroundJobToolName, input: {} };

export const finishJob = (result: string): ScriptedCall => ({
  callTool: finishJobToolName,
  input: { result },
});

export const keepWorking = (notepad: string): ScriptedCall => ({
  callTool: keepWorkingToolName,
  input: { notepad },
});

export const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

export const sentTexts = () =>
  fakeTelegram.sent.map(({ body }) => body.text ?? "");

export interface JobStartRow extends Record<string, SqlStorageValue> {
  job_id: string;
  origin: string;
  status: string;
  subject_id: string | null;
  start_event_id: string;
  start_context: string | null;
  trust_level: string;
  source_connections: string;
  may_hold_private_text: number;
  waits_for_place: number;
  steps_done: number;
}

export const jobsOf = (ownerId: string) =>
  rowsOf<JobStartRow>(
    ownerId,
    "SELECT * FROM background_jobs ORDER BY started_at, rowid"
  );

export const startContextOf = ({ start_context }: JobStartRow) =>
  JSON.parse(start_context ?? "{}");

export const setsDueTask = async (
  ownerId: string,
  prompt: string,
  {
    setBy = "owner",
    sourceEventId = crypto.randomUUID(),
    repeats = false,
  }: {
    readonly setBy?: Schedule["setBy"];
    readonly sourceEventId?: string;
    readonly repeats?: boolean;
  } = {}
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* setsDueTaskEffect() {
        const { schedule } = yield* (yield* Schedules).set({
          action: { _tag: "RunPrompt", prompt },
          setBy,
          dueAt: DateTime.subtract(yield* DateTime.now, { seconds: 5 }),
          sourceEventId,
          ...(repeats
            ? {
                repeat: {
                  rule: { _tag: "Daily" as const, time: "07:00" },
                  timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Warsaw"),
                },
              }
            : {}),
        });
        expect(schedule.promptOrigin).toBe(promptOriginOf(schedule));
        return schedule.scheduleId;
      })
    )
  );

export const firesTask = async (
  ownerId: string,
  prompt: string,
  options: Parameters<typeof setsDueTask>[2] = {}
) => {
  const scheduleId = await setsDueTask(ownerId, prompt, options);
  await ringAlarm(ownerId);
  return scheduleId;
};

export const ownerWhoWrote = async (userId: number) => {
  const ownerId = await ownerWithConnection(userId);
  scriptModel([{ say: "Hello." }]);
  await say(userId, "hello", 0);
  resetFakes();
  return ownerId;
};

export const flatsUrl = `https://site.test${testSitePath}/flats`;

export const everyKindOfRead = (goal: string): readonly ScriptedJobStep[] => [
  { callTool: searchWebToolName, input: { query: "flats near the park" } },
  {
    callTool: runBrowserTaskToolName,
    input: { goal, startUrl: flatsUrl, locale: "en-GB" },
  },
  {
    callTool: "finish",
    input: { result: "found", quotes: ["Flat by the park: 2 rooms, 2800 zł"] },
  },
  { callTool: notesToolName, input: { op: "search", query: "flat" } },
  mcpCallOf(testMcpCatalogId, "search", { query: "flat" }),
  {
    callTool: runScriptToolName,
    input: {
      sources: { notes: true },
      script: `async function run(api) {
  const notes = await api.notes({});
  return { values: notes.length };
}`,
    },
  },
];

export const jobToolResults = () =>
  (fakeJobModel.doGenerateCalls.at(-1)?.prompt ?? [])
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .flatMap((part) =>
      part.type === "tool-result"
        ? [{ name: part.toolName, type: part.output.type }]
        : []
    );
