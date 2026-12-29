import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { runScriptToolName } from "../src/code-mode/script-api.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { fixedFollowUpPrompt } from "../src/schedule/fixed-follow-up-prompt.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import type { SetScheduleRequest } from "../src/schedule/schedules.ts";
import { useFakeClock } from "./fake-clock.ts";
import { lastLookPrompt, resetLookModel } from "./fake-look-model.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  execute,
  keepNote,
  noteIdOf,
  rowsOf,
} from "./forget-test-agent.ts";
import {
  brings,
  look,
  otherTopic,
  ownerWithGoal,
  picks,
  resultsOf,
} from "./goal-looks.ts";
import { say } from "./mcp-approval-flow.ts";
import {
  brief,
  briefEnds,
  fireDue,
  ownerWithBrief,
  startMorning,
} from "./nights-and-briefs.ts";
import { startWatch } from "./trigger-flow.ts";

const noteText = "The ferry costs 42 euro";

const countsNotes = (intents = "[]") => ({
  callTool: runScriptToolName,
  input: {
    sources: { notes: true },
    script: `async function run(api) {
      const notes = await api.notes({ search: "ferry" });
      return { values: { ferryNotes: notes.length }, intents: ${intents} };
    }`,
  },
});

const computed = String.raw`"ferryNotes":1`;

const intentOf = (tool: string, input: unknown) =>
  JSON.stringify([{ tool, input }]);

const createsPage = intentOf(callMcpToolToolName, {
  connection: testMcpCatalogId,
  tool: "create_page",
  arguments: { title: "Plan" },
});

const setsReminder = intentOf(schedulesToolName, {
  op: "set",
  action: { _tag: "SendText", text: "Take the ferry" },
  localDueTime: "2031-03-20T09:00",
});

const lastPrompt = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const scriptRunsOf = (ownerId: string) =>
  rowsOf<{ event_id: string }>(
    ownerId,
    "SELECT event_id FROM model_usage WHERE task = 'script_run'"
  );

const fires = async (
  ownerId: string,
  request: Pick<SetScheduleRequest, "action" | "setBy">
) => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* setDue() {
        const schedules = yield* Schedules;
        yield* schedules.set({
          ...request,
          dueAt: DateTime.subtract(yield* DateTime.now, { seconds: 5 }),
          repeat: undefined,
          sourceEventId: "side-session-script",
        });
      })
    )
  );
  await fireDue(ownerId);
  await briefEnds(ownerId);
};

const connect = (ownerId: string) =>
  env.MCP_HUB.getByName(ownerId).addConnection(
    testMcpCatalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );

useFakeClock();

beforeEach(() => {
  startMorning();
  resetLookModel();
});

describe("A Script in a Side Session", { timeout: 60_000 }, () => {
  it("runs in a Scheduled Task, and an Intent gets no Operation that the run does not have", async () => {
    const ownerId = await ownerWithBrief(963_001);
    await keepNote(ownerId, noteText, "ferry-note");
    const schedules = () =>
      rowsOf(ownerId, "SELECT text FROM schedules WHERE text LIKE '%ferry%'");
    const before = await schedules();
    scriptModel([countsNotes(setsReminder), { say: "One ferry Note." }]);

    await fires(ownerId, {
      action: { _tag: "RunPrompt", prompt: "Count my travel Notes" },
      setBy: "owner",
    });

    expect(lastPrompt()).toContain(computed);
    expect(lastPrompt()).toContain(
      "schedules does not have this op here. Nothing was changed. Give op as one of: list."
    );
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("One ferry Note.");
    expect(await scriptRunsOf(ownerId)).toHaveLength(1);
    expect(await schedules()).toEqual(before);
  });

  it("runs in a Trigger Turn", async () => {
    const ownerId = await ownerWithBrief(963_002);
    await keepNote(ownerId, noteText, "ferry-note");
    await startWatch(963_002, ownerId);

    scriptModel([
      {
        callTool: notesToolName,
        input: { op: "add", text: "invoice from Globex" },
      },
      { say: "Noted." },
      countsNotes(),
      { say: "Globex, and one ferry Note." },
    ]);
    await say(963_002, "note: invoice from Globex", fakeTelegram.sent.length);
    await briefEnds(ownerId);

    expect(lastPrompt()).toContain(computed);
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
      "Globex, and one ferry Note."
    );
  });

  it("runs in a follow-up", async () => {
    const ownerId = await ownerWithBrief(963_003);
    await keepNote(ownerId, noteText, "ferry-note");
    await execute(ownerId, [
      `UPDATE notes SET open_loop_kind = 'task', open_loop_state = 'open' WHERE text = '${noteText}'`,
    ]);
    const noteId = await noteIdOf(ownerId, noteText);
    scriptModel([countsNotes(), { say: "Did you book the ferry?" }]);

    await fires(ownerId, {
      action: { _tag: "RunPrompt", prompt: fixedFollowUpPrompt([noteId]) },
      setBy: "agent",
    });

    expect(lastPrompt()).toContain(computed);
    expect(await scriptRunsOf(ownerId)).toHaveLength(1);
  });

  it("runs in the Brief", async () => {
    const ownerId = await ownerWithBrief(963_004);
    await keepNote(ownerId, noteText, "ferry-note");

    await brief(ownerId, [countsNotes(), { say: "Good morning." }]);

    expect(lastPrompt()).toContain(computed);
    expect(await scriptRunsOf(ownerId)).toHaveLength(1);
  });

  it("runs in a Quiet Look, where an Intent changes nothing and makes no card, and the help keeps the id of the Note that it read", async () => {
    const ownerId = await ownerWithGoal(963_005);
    await connect(ownerId);
    await keepNote(ownerId, noteText, "ferry-note");
    const calls = fakeMcpServer.calls.length;

    await look(ownerId, "first", [
      picks(),
      otherTopic,
      countsNotes(createsPage),
      brings("i counted your ferry notes"),
    ]);

    expect(lastLookPrompt()).toContain(computed);
    expect(await resultsOf(ownerId)).toEqual(["help"]);
    expect(await scriptRunsOf(ownerId)).toHaveLength(1);
    expect(
      fakeMcpServer.calls.slice(calls).map(({ tool }) => tool)
    ).not.toContain("create_page");
    expect(
      await rowsOf(ownerId, "SELECT pending_approval_id FROM pending_approvals")
    ).toEqual([]);
    const [help] = await rowsOf<{ source_ids: string }>(
      ownerId,
      "SELECT source_ids FROM goal_helps"
    );
    expect(help?.source_ids).toContain(await noteIdOf(ownerId, noteText));
  });
});
