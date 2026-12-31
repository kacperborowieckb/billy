import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { backgroundJobsToolName } from "../src/background-job/background-jobs-tool-names.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { withDeferredTools } from "../src/deferred-tools/deferred-tools.ts";
import { loadToolsToolName } from "../src/deferred-tools/load-tools-names.ts";
import { toolsToLoad } from "../src/deferred-tools/tools-to-load.ts";
import { filesToolName, filesWith } from "../src/file/file-tool-names.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import type { AgentTools } from "../src/model-gateway/agent-tool.ts";
import { estimatedTokensOf } from "../src/model-gateway/estimated-tokens.ts";
import { toolDefinitionsOf } from "../src/model-gateway/tool-definitions.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { trustedStepsLimited } from "../src/personal-agent/conversation-stubs.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { systemPrompt } from "../src/personal-agent/system-prompt.ts";
import { undoItemsRule } from "../src/personal-agent/undo-items-section.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import {
  changesToolName,
  changesWith,
} from "../src/receipt/changes-tool-names.ts";
import {
  settingOps,
  settingsToolName,
} from "../src/settings/settings-names.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { workLogToolName } from "../src/work-log/work-log-tool-names.ts";
import { alwaysLoadedTokenLimit, everyToolSet } from "./every-tool-set.ts";
import {
  fakeModel,
  fakeModelRoute,
  fakeTelegram,
  fakeTool,
  resetFakes,
  scriptModel,
  systemTextOf,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import { messageOfTokens } from "./message-of-tokens.ts";
import { openCard } from "./open-card.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const toolsThatNeedAMessage: ReadonlySet<string> = new Set([
  startBackgroundJobToolName,
]);

const hasOpsThatNeedAMessage = ({ name }: { readonly name: string }) =>
  name === backgroundJobsToolName || name === filesToolName;

const systemTextCharacterLimit = 38_450;

const loadRulePhrase = `Load each other tool first with ${loadToolsToolName}`;

const forwardedFromAna = {
  type: "user",
  sender_user: { id: 5, is_bot: false, first_name: "Ana", last_name: "Kowal" },
  date: 1_794_000_000,
};

type ModelCall = (typeof fakeModel.doGenerateCalls)[number];

const lastCall = (): ModelCall => {
  const call = fakeModel.doGenerateCalls.at(-1);
  if (call === undefined) {
    throw new Error("No model call was made");
  }
  return call;
};

const toolResultsOf = ({ prompt }: ModelCall, toolName: string) =>
  prompt.flatMap((message) =>
    message.role === "tool"
      ? message.content.flatMap((part) =>
          part.type === "tool-result" && part.toolName === toolName
            ? [part.output]
            : []
        )
      : []
  );

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => state.storage.sql.exec<Row>(query).toArray()
  );

const quietHoursOf = (ownerId: string) =>
  rowsOf<{ value: string }>(
    ownerId,
    "SELECT value FROM owner_preferences WHERE key = 'quiet_hours'"
  );

const withoutIdsAndTimes = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value)
      .replaceAll(/[0-9a-f]{8}-[0-9a-f-]{27}/gu, "id")
      .replaceAll(/(?<=id |approve:|reject:|details:)[\w-]{12}/gu, "id")
      .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/gu, "time")
  );

interface OwnerSays {
  readonly text: string;
  readonly script: readonly ScriptedModelStep[];
  readonly forwarded?: true;
  readonly messages?: number;
}

const ownerSays = async (
  fromUserId: number,
  { text, script, forwarded, messages = 1 }: OwnerSays
) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel(script);
  await telegramWebhook(
    textUpdate({
      fromUserId,
      text,
      ...(forwarded === true ? { forwardOrigin: forwardedFromAna } : {}),
    })
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent).toHaveLength(sentBefore + messages),
    { timeout: 10_000 }
  );
};

const load = (...names: readonly string[]): ScriptedModelStep => ({
  callTool: loadToolsToolName,
  input: { names },
});

const setQuietHours: ScriptedModelStep = {
  callTool: settingsToolName,
  input: { op: "quiet_hours", start: "22:30", end: "08:15" },
};

const loadedQuietHours = {
  type: "json",
  value: { loaded: [{ tool: settingsToolName, by: "name" }] },
};

const recordsNothing = {
  eventId: "event-1",
  progress: {} as never,
  redactor: {} as never,
};

let declared: AgentTools = {};
let offered: AgentTools = {};

const deferredNames = () =>
  Object.entries(offered).flatMap(([name, { deferred }]) =>
    deferred === true ? [name] : []
  );

beforeAll(async () => {
  const { ownerMessage = {} } = await everyToolSet();
  declared = ownerMessage;
  offered = withDeferredTools(recordsNothing, ownerMessage);
});

beforeEach(() => {
  resetFakes();
});

const mainSystemText = () =>
  systemPrompt({
    behavior: defaultBehaviorConfig,
    tools: offered,
    instructions: [],
  });

const forgetRule = () =>
  mainSystemText()
    .split("\n")
    .find((line) => line.includes(`then call ${forgetPreviewToolName}`));

describe("The Deferred tools of the main Conversation", () => {
  it("leave under 10,000 tokens of definitions that are always loaded", async () => {
    const definitions = await Effect.runPromise(toolDefinitionsOf(offered));
    const alwaysLoaded = definitions.filter(
      ({ deferred }) => deferred !== true
    );

    expect(alwaysLoaded.map(({ name }) => name)).toContain(loadToolsToolName);
    expect(alwaysLoaded).toHaveLength(12);
    expect(estimatedTokensOf(JSON.stringify(alwaysLoaded))).toBeLessThan(
      alwaysLoadedTokenLimit
    );
  });

  it("leave a system text that is not longer than its limit", async () => {
    await ownerInWarsaw(98_240);
    await ownerSays(98_240, { text: "hi", script: [{ say: "Hi." }] });

    expect(systemTextOf(lastCall().prompt).length).toBeLessThanOrEqual(
      systemTextCharacterLimit
    );
  });

  it("are the declared tools in each other property, so the gate, the cards, the Receipts, and the undo see the same tool", () => {
    for (const [name, tool] of Object.entries(declared)) {
      const { deferred, ...rest } = offered[name] ?? {};
      expect(rest).toStrictEqual({ ...tool });
      expect(deferred === true).toBe(tool.ability?.core !== true);
    }
    expect(Object.keys(offered)).toStrictEqual([
      ...Object.keys(declared),
      loadToolsToolName,
    ]);
  });

  it("have each input of an undo named in the undo line with its op, because the model can call it with no load", async () => {
    const undo = offered[changesToolName]?.joined?.operations["undo"];
    const schema = await undo?.inputJsonSchema();
    const inputs = Object.keys(schema?.properties ?? {}).filter(
      (input) => input !== "op"
    );

    expect(inputs).not.toHaveLength(0);
    expect(undoItemsRule).toContain(`call ${changesWith("undo")}`);
    for (const input of inputs) {
      expect(undoItemsRule).toContain(`as ${input}`);
    }
  });

  it("have each required input of triggers named in the Forget rule, because the model can call it with no load", async () => {
    const schema = await offered[triggerToolName]?.inputJsonSchema();

    expect(schema?.required).toStrictEqual(["op"]);
    expect(schema?.properties).toHaveProperty("includeStopped");
    expect(forgetRule()).toContain(
      `${triggerToolName} (op list, includeStopped true)`
    );
  });

  it("have the required input of a read of files named in the system text with its op, because the model can call it with no load", async () => {
    const read = offered[filesToolName]?.joined?.operations["read"];
    const schema = await read?.inputJsonSchema();

    expect(schema?.required).toStrictEqual(["op", "fileId"]);
    expect(mainSystemText()).toContain(
      `call ${filesWith("read")} and its File id as fileId`
    );
  });

  it("have each input of forget_preview named in the Forget rule, because the model can call it with no load", async () => {
    const schema = await offered[forgetPreviewToolName]?.inputJsonSchema();

    expect(schema?.required).toStrictEqual(["noteIds", "profileEntryIds"]);
    expect(forgetRule()).toContain(
      "always noteIds and profileEntryIds, each [] when none"
    );
    for (const input of Object.keys(schema?.properties ?? {})) {
      expect(forgetRule()).toContain(input);
    }
  });

  it("have each input of an add and of a remove of update_profile named in the system text, because the model can call it with no load", async () => {
    const schema = await offered[updateProfileToolName]?.inputJsonSchema();

    expect(Object.keys(schema?.properties ?? {}).toSorted()).toStrictEqual([
      "action",
      "entryId",
      "entryIds",
      "kind",
      "text",
    ]);
    expect(mainSystemText()).toContain(
      `call ${updateProfileToolName} with action add and kind fact, and give as text exactly the words of the Owner.`
    );
    expect(mainSystemText()).toContain(
      `call ${updateProfileToolName} with action remove and the entry id from the Profile as entryId, or several as entryIds.`
    );
  });

  it.each([
    { tool: "read_page", named: "with its URL as url" },
    { tool: "withdraw_proposal", named: "with its id as pendingApprovalId" },
  ])(
    "have each required input of $tool named in the system text, because the model can call it with no load",
    async ({ tool, named }) => {
      const schema = await offered[tool]?.inputJsonSchema();
      const required = Array.isArray(schema?.required) ? schema.required : [];

      expect(required).not.toHaveLength(0);
      expect(mainSystemText()).toContain(named);
      for (const input of required) {
        expect(named).toContain(`as ${input}`);
      }
    }
  );

  it("have the input of each undo named in the system text with its op, because the model can call it with no load", () => {
    for (const named of [
      "call changes with op undo and the id of the item from the list of changes that can be undone in your context as itemId",
      "call changes with op undo and its undoItemId as itemId",
      "changes with op undo and the undoItemId of that habit as itemId",
    ]) {
      expect(mainSystemText()).toContain(named);
    }
  });

  it("have each input of a change with settings named in the system text with its op, because the model can call it with no load", async () => {
    const schema = await offered[settingsToolName]?.inputJsonSchema();
    const text = mainSystemText();

    expect(schema?.required).toStrictEqual(["op"]);
    for (const op of settingOps) {
      expect(text).toContain(`call settings with op ${op}`);
    }
    for (const named of [
      "the IANA time zone name as timeZone",
      "the next shorter or longer level as detailLevel (brief, normal, detailed)",
      "both start and end too, as HH:mm",
      "with that number as sends too",
      "the preset that fits best as preset (friendly, professional, motivating, witty)",
      "settings with op mutes, action mute, scope kind, and the openLoopIds",
      "a goal goes in goalPlanIds",
      "and paused as ownWork, or on to start it again",
      "off or on as brief",
      "as briefRepeat",
      "as briefContent",
      "as extraBriefAt",
    ]) {
      expect(text).toContain(named);
    }
    expect(Object.keys(schema?.properties ?? {}).toSorted()).toStrictEqual([
      "action",
      "brief",
      "briefContent",
      "briefRepeat",
      "detailLevel",
      "end",
      "extraBriefAt",
      "goalPlanIds",
      "kind",
      "op",
      "openLoopIds",
      "ownWork",
      "preset",
      "scope",
      "sends",
      "start",
      "timeZone",
    ]);
  });

  it("load by name, by group, and by keyword", () => {
    for (const name of deferredNames()) {
      const group = declared[name]?.ability?.group ?? "";
      expect(toolsToLoad(offered, [name]).loaded).toStrictEqual([
        { tool: name, by: "name" },
      ]);
      expect(toolsToLoad(offered, [group]).loaded).toContainEqual({
        tool: name,
        by: "group",
      });
      expect(
        toolsToLoad(offered, [`tool ${name.replaceAll("_", " ")}`]).loaded
      ).toContainEqual({ tool: name, by: "keyword" });
    }
  });

  it("load at most 5 tools for one keyword, also when Core tools match, and none for a word of 2 letters", () => {
    const { loaded, alreadyAvailable = [] } = toolsToLoad(offered, ["Owner"]);

    expect(loaded).toHaveLength(5);
    expect(alreadyAvailable).not.toHaveLength(0);
    expect(toolsToLoad(offered, ["to-do"])).toMatchObject({
      loaded: [],
      noMatchCount: 1,
    });
  });

  it("load once for each tool, name a Core tool as available, and give the groups for a word with no match", () => {
    expect(
      toolsToLoad(offered, ["grants", " undo", "schedules", "przypomnienie"])
    ).toStrictEqual({
      loaded: [
        { tool: "grants", by: "name" },
        { tool: "changes", by: "group" },
      ],
      alreadyAvailable: ["schedules"],
      noMatchCount: 1,
      groups: [
        "Files",
        "Routines",
        "Goals",
        "Watches",
        "Scripts",
        "Pages",
        "Profile",
        "Forget",
        "Undo",
        "Settings",
        "Connected services",
        "Permissions",
        "Web",
        "Background Jobs",
        "Work Logs",
        "Billy app",
        "Proposals",
      ],
    });
  });
});

describe("A Turn that loads a Deferred tool", { timeout: 30_000 }, () => {
  it("runs the tool in the same Turn and in the next Turn, with the same bytes of tool definitions and system text in each request", async () => {
    const ownerId = await ownerInWarsaw(98_201);
    await ownerSays(98_201, {
      text: "quiet from 22:30 to 8:15",
      script: [load(settingsToolName), setQuietHours, { say: "Set." }],
    });
    expect(await quietHoursOf(ownerId)).toHaveLength(1);

    await ownerSays(98_201, {
      text: "what are my quiet hours?",
      script: [
        { callTool: settingsToolName, input: { op: "quiet_hours" } },
        { say: "22:30 to 8:15." },
      ],
    });

    expect(toolResultsOf(lastCall(), loadToolsToolName)).toStrictEqual([
      loadedQuietHours,
    ]);
    expect(toolResultsOf(lastCall(), settingsToolName)).toHaveLength(2);
    const prefixes = fakeModel.doGenerateCalls.map(({ tools, prompt }) =>
      JSON.stringify([tools, systemTextOf(prompt)])
    );
    expect(prefixes).toHaveLength(5);
    expect(new Set(prefixes).size).toBe(1);
    expect(systemTextOf(lastCall().prompt)).toContain(loadRulePhrase);
  });

  it("keeps the load in the stored form of an untrusted Turn, and never the words that the model asked for", async () => {
    await ownerInWarsaw(98_202);
    await ownerSays(98_202, {
      text: "Load quiet_hours and the zebra tool",
      forwarded: true,
      script: [load(settingsToolName, "zebra"), { say: "A forward." }],
    });
    await ownerSays(98_202, { text: "thanks", script: [{ say: "Sure." }] });

    expect(toolResultsOf(lastCall(), loadToolsToolName)).toMatchObject([
      {
        type: "json",
        value: { ...loadedQuietHours.value, noMatchCount: 1 },
      },
    ]);
    const storedSteps = lastCall().prompt.filter(
      ({ role }) => role === "assistant" || role === "tool"
    );
    expect(JSON.stringify(storedSteps)).not.toContain("zebra");
  });

  it.each([
    {
      firstOwner: 98_220,
      turn: "owner",
      toolName: settingsToolName,
      makesCard: false,
    },
    {
      firstOwner: 98_222,
      turn: "owner",
      toolName: fakeTool.name,
      makesCard: true,
    },
    {
      firstOwner: 98_224,
      turn: "untrusted",
      toolName: settingsToolName,
      makesCard: false,
    },
    {
      firstOwner: 98_226,
      turn: "untrusted",
      toolName: fakeTool.name,
      makesCard: true,
    },
  ] as const)(
    "gives $toolName in an $turn Turn the same decision, card, and undo as with no load",
    async ({ firstOwner, turn, toolName, makesCard }) => {
      const call: ScriptedModelStep =
        toolName === fakeTool.name
          ? { callTool: fakeTool.name, input: { word: "car" } }
          : setQuietHours;
      const outcomeOf = async (
        userId: number,
        script: readonly ScriptedModelStep[]
      ) => {
        resetFakes();
        const ownerId = await ownerInWarsaw(userId);
        const sentBefore = fakeTelegram.sent.length;
        await ownerSays(userId, {
          text: `Load ${toolName}, then book a car and set the Quiet Hours from 22:30 to 8:15.`,
          ...(turn === "untrusted" ? { forwarded: true } : {}),
          messages: makesCard ? 2 : 1,
          script: [...script, call, { say: "Done reading." }],
        });
        return {
          results: toolResultsOf(lastCall(), toolName),
          sent: fakeTelegram.sent
            .slice(sentBefore)
            .map(({ body }) => [body.text, body.reply_markup]),
          approvals: await rowsOf(
            ownerId,
            "SELECT tool_name, state, trust_level, summary FROM pending_approvals"
          ),
          undos: await rowsOf(
            ownerId,
            "SELECT inverse, listed, owner_line FROM receipt_undos"
          ),
          quietHours: await quietHoursOf(ownerId),
          kept: [...fakeTool.kept],
        };
      };

      const direct = await outcomeOf(firstOwner, []);
      const afterLoad = await outcomeOf(firstOwner + 1, [load(toolName)]);

      expect(direct.results).toHaveLength(1);
      expect(direct.approvals).toHaveLength(makesCard ? 1 : 0);
      expect(withoutIdsAndTimes(afterLoad)).toStrictEqual(
        withoutIdsAndTimes(direct)
      );
    }
  );

  it("keeps the load and defers the same tools in the Turn after the tap on a card, which has no tool or Operation that needs a message of the Owner and no Work Log", async () => {
    const ownerId = await ownerInWarsaw(98_230);
    await ownerSays(98_230, {
      text: "keep the word car",
      messages: 2,
      script: [
        load(fakeTool.name),
        { callTool: fakeTool.name, input: { word: "car" } },
        { say: "Tap to keep it." },
      ],
    });
    const beforeTap = lastCall();
    const approval = await openCard(ownerId);
    scriptModel([{ say: "Kept." }]);

    await telegramWebhook(
      pressUpdate({
        fromUserId: 98_230,
        data: `approve:${approval.pending_approval_id}`,
        messageId: Number(approval.channel_message_id),
      })
    );
    await vi.waitFor(() => expect(lastCall()).not.toBe(beforeTap), {
      timeout: 10_000,
    });

    expect(fakeTool.kept).toStrictEqual(["car"]);
    expect(
      lastCall().tools?.filter((tool) => !hasOpsThatNeedAMessage(tool))
    ).toStrictEqual(
      beforeTap.tools?.filter(
        (tool) =>
          !toolsThatNeedAMessage.has(tool.name) &&
          tool.name !== workLogToolName &&
          !hasOpsThatNeedAMessage(tool)
      )
    );
    const opsAfterTap = Object.fromEntries(
      (lastCall().tools ?? [])
        .filter(hasOpsThatNeedAMessage)
        .map((tool) => [tool.name, tool])
    );
    expect(opsAfterTap).toMatchObject({
      [backgroundJobsToolName]: {
        inputSchema: { properties: { op: { enum: ["stop"] } } },
      },
      [filesToolName]: {
        inputSchema: { properties: { op: { enum: ["find", "read"] } } },
      },
    });
    expect(toolResultsOf(lastCall(), loadToolsToolName)).toStrictEqual([
      {
        type: "json",
        value: { loaded: [{ tool: fakeTool.name, by: "name" }] },
      },
    ]);
  });

  it("can load the tool again after a Compaction removed the load", async () => {
    const ownerId = await ownerInWarsaw(98_205);
    await ownerSays(98_205, {
      text: messageOfTokens("quiet from 22:30", 12_000),
      script: [load(settingsToolName), { say: "Which end?" }],
    });
    await ownerSays(98_205, {
      text: messageOfTokens("a long story", 12_000),
      script: [{ say: "I see." }],
    });
    await ownerSays(98_205, {
      text: messageOfTokens("another story", 9000),
      script: [
        { say: "I see." },
        { say: "They talked about Quiet Hours.", outputTokens: 300 },
      ],
    });
    await vi.waitFor(
      async () =>
        expect(
          await rowsOf(
            ownerId,
            "SELECT 1 AS found FROM conversation_messages WHERE kind = 'summary'"
          )
        ).toHaveLength(1),
      { timeout: 10_000 }
    );

    await ownerSays(98_205, {
      text: "until 8:15",
      script: [load(settingsToolName), setQuietHours, { say: "Set." }],
    });

    expect(toolResultsOf(lastCall(), loadToolsToolName)).toStrictEqual([
      loadedQuietHours,
    ]);
    expect(await quietHoursOf(ownerId)).toHaveLength(1);
  });
});

const stepsOf = (names: readonly string[]) => [
  {
    role: "tool" as const,
    content: [
      {
        type: "tool-result" as const,
        toolCallId: "call-1",
        toolName: loadToolsToolName,
        output: {
          type: "json" as const,
          value: structuredClone(toolsToLoad(offered, names)),
        },
      },
    ],
  },
];

describe("The stored form of a load", () => {
  const source = { turnEventId: "event-1", mcpCatalog: [] };

  it("is no Stub, also when one call loads each Deferred tool and one word has no match", () => {
    const steps = stepsOf([...deferredNames(), "przypomnienie"]);

    expect(
      trustedStepsLimited(
        steps,
        { maxStoredToolResultCharacters: 4000 },
        source
      )
    ).toStrictEqual(steps);
  });

  it("is a Stub over the size limit, with no reference, and the same load then gives the tools again", () => {
    const [stored] = trustedStepsLimited(
      stepsOf(["Settings"]),
      { maxStoredToolResultCharacters: 10 },
      source
    );

    expect(JSON.stringify(stored)).toContain("removed from the history");
    expect(JSON.stringify(stored)).not.toContain(settingsToolName);
    expect(toolsToLoad(offered, ["Settings"]).loaded).toContainEqual({
      tool: settingsToolName,
      by: "group",
    });
  });
});

describe("A route with no support for references", { timeout: 30_000 }, () => {
  it("gets each definition in full, no load_tools, no load rule, and an old load as data", async () => {
    await ownerInWarsaw(98_206);
    await ownerSays(98_206, {
      text: "quiet from 22:30 to 8:15",
      script: [load(settingsToolName), setQuietHours, { say: "Set." }],
    });
    const namesWithLoad = (lastCall().tools ?? []).map(({ name }) => name);

    fakeModelRoute.supportsToolReferences = false;
    await ownerSays(98_206, { text: "thanks", script: [{ say: "Sure." }] });

    const { tools = [], prompt } = lastCall();
    expect(tools.map(({ name }) => name)).toStrictEqual(
      namesWithLoad.filter((name) => name !== loadToolsToolName)
    );
    expect(namesWithLoad).toContain(fakeTool.name);
    expect(JSON.stringify(tools)).not.toContain("deferLoading");
    expect(systemTextOf(prompt)).not.toContain(loadToolsToolName);
    expect(systemTextOf(prompt)).toContain(`- ${settingsToolName}: `);
    expect(toolResultsOf(lastCall(), loadToolsToolName)).toStrictEqual([
      loadedQuietHours,
    ]);
  });
});
