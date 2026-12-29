import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { expiredNotice } from "../src/approval/approval-status.ts";
import {
  notAnActionRefusal,
  unchangingActionRefusal,
} from "../src/approval/draft-proposal.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../src/approval/proposal-tool-names.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { connectionsToolName } from "../src/mcp/connections-tool-names.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { findMcpToolsToolName } from "../src/mcp/mcp-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { routinesToolName } from "../src/routine/routine-tool-names.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import {
  fakeUntappedTools,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

interface ProposalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  state: string;
  channel_message_id: string | null;
  proposal: string;
  expires_at: string;
}

interface SeedCall {
  readonly tool: string;
  readonly input: Record<string, unknown>;
}

interface Seeded {
  readonly noteId: (text: string) => string;
  readonly scheduleId: (text: string) => string;
  readonly entryId: (text: string) => string;
}

interface ActionCase {
  readonly name: string;
  readonly tool: string;
  readonly seed: readonly SeedCall[];
  readonly input: (seeded: Seeded) => Record<string, unknown>;
  readonly line: string;
  readonly undoable: boolean;
  readonly data: string;
  readonly changedTo: unknown;
  readonly connected?: true;
}

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const proposalsOf = (ownerId: string) =>
  rowsOf<ProposalRow>(
    ownerId,
    "SELECT * FROM pending_approvals WHERE kind = 'choice_proposal' ORDER BY position"
  );

const dataOf = async (ownerId: string, query: string) => {
  const rows = await rowsOf(ownerId, query);
  return rows.map((row) => Object.values(row));
};

const idleInbox = (ownerId: string) =>
  vi.waitFor(
    async () => {
      const pending = await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      );
      expect(pending).toEqual([]);
    },
    { timeout: 10_000 }
  );

let nextMessageId = 1000;

const say = async (userId: number, ownerId: string, text: string) => {
  nextMessageId += 1;
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text, messageId: nextMessageId })
  );
  await idleInbox(ownerId);
};

interface Owner {
  readonly userId: number;
  readonly ownerId: string;
}

const pressData = async (
  { userId, ownerId }: Owner,
  data: string,
  proposal: ProposalRow
) => {
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data,
      messageId: Number(proposal.channel_message_id),
    })
  );
  await idleInbox(ownerId);
};

const press = (owner: Owner, answer: string, proposal: ProposalRow) =>
  pressData(owner, `${answer}:${proposal.pending_approval_id}`, proposal);

const seededOf = async (ownerId: string): Promise<Seeded> => {
  const idsBy = async (query: string) => {
    const rows = await rowsOf<{ id: string; text: string }>(ownerId, query);
    return (text: string) => rows.find((row) => row.text === text)?.id ?? "";
  };
  return {
    noteId: await idsBy("SELECT note_id AS id, text FROM notes"),
    scheduleId: await idsBy(
      "SELECT schedule_id AS id, text FROM schedules WHERE action != 'night_review'"
    ),
    entryId: await idsBy("SELECT entry_id AS id, text FROM profile_entries"),
  };
};

const ownerWith = async (
  userId: number,
  seed: readonly SeedCall[],
  connected?: true
) => {
  const ownerId = await addOwner(userId);
  if (connected === true) {
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
  }
  scriptModel([{ say: "Hi." }]);
  await say(userId, ownerId, "hi");
  if (seed.length > 0) {
    scriptModel([
      ...seed.map(({ tool, input }) => ({ callTool: tool, input })),
      { say: "Done." },
    ]);
    await say(userId, ownerId, "set this up: Likes tea");
  }
  return ownerId;
};

const offerOf = (name: string, tool: string, input: unknown) => ({
  callTool: makeProposalToolName,
  input: { choices: [{ name, actions: [{ tool, input }] }] },
});

const offer = async (
  { userId, ownerId }: Owner,
  tool: string,
  input: unknown
) => {
  scriptModel([offerOf("Do it", tool, input), { say: "Here is my offer." }]);
  await say(userId, ownerId, "what should I change?");
  const proposals = await proposalsOf(ownerId);
  const proposal = proposals.at(-1);
  expect(proposal).toMatchObject({ state: "pending" });
  return proposal as ProposalRow;
};

const buttonsOf = (proposal: ProposalRow) =>
  fakeTelegram.sent
    .flatMap(({ body }) => body.reply_markup?.inline_keyboard ?? [])
    .flat()
    .flatMap((button) =>
      "callback_data" in button &&
      button.callback_data?.endsWith(proposal.pending_approval_id)
        ? [{ text: button.text, data: button.callback_data }]
        : []
    );

const buttonTextsOf = (proposal: ProposalRow) =>
  buttonsOf(proposal).map(({ text }) => text);

const toolOutputsOf = (toolName: string) =>
  (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .flatMap((part) =>
      part.type === "tool-result" && part.toolName === toolName
        ? [JSON.stringify(part.output)]
        : []
    );

const actionRunsOf = (ownerId: string) =>
  dataOf(
    ownerId,
    "SELECT state FROM proposal_action_runs ORDER BY action_index"
  );

const warsaw = {
  tool: settingsToolName,
  input: { op: "time_zone", timeZone: "Europe/Warsaw" },
};

const task = (text: string) => ({
  tool: notesToolName,
  input: { op: "add", text, openLoop: { kind: "task" } },
});

const reminder = (text: string) => ({
  tool: schedulesToolName,
  input: {
    op: "set",
    action: { _tag: "SendText", text },
    localDueTime: "2099-11-26T09:00",
    ownerAskedForSchedule: true,
  },
});

const notes = "SELECT text FROM notes ORDER BY text";

const preference = (key: string) =>
  `SELECT value FROM owner_preferences WHERE key = '${key}'`;

const ownerSchedules =
  "SELECT text, state, next_due_at FROM schedules WHERE action != 'night_review' AND set_by = 'owner' ORDER BY text";

const cases: readonly ActionCase[] = [
  {
    name: "keep a Note",
    tool: notesToolName,
    seed: [],
    input: () => ({ op: "add", text: "buy milk" }),
    line: 'Keep Note "buy milk"',
    undoable: true,
    data: notes,
    changedTo: [["buy milk"]],
  },
  {
    name: "remove from the Profile",
    tool: updateProfileToolName,
    seed: [
      {
        tool: updateProfileToolName,
        input: {
          action: "add",
          kind: "fact",
          text: "Likes tea",
        },
      },
    ],
    input: ({ entryId }) => ({
      action: "remove",
      entryId: entryId("Likes tea"),
    }),
    line: 'Remove from the Profile: "Likes tea"',
    undoable: true,
    data: "SELECT text FROM profile_entries",
    changedTo: [],
  },
  {
    name: "change the Quiet Hours",
    tool: settingsToolName,
    seed: [],
    input: () => ({ op: "quiet_hours", start: "21:00", end: "07:00" }),
    line: "Set the Quiet Hours from 21:00 to 07:00",
    undoable: true,
    data: preference("quiet_hours"),
    changedTo: [['{"start":"21:00","end":"07:00"}']],
  },
  {
    name: "mute the kind of an Open Loop",
    tool: settingsToolName,
    seed: [task("buy milk")],
    input: ({ noteId }) => ({
      op: "mutes",
      action: "mute",
      scope: "kind",
      openLoopIds: [noteId("buy milk")],
    }),
    line: 'Mute all Open Loops of the kind that Note "buy milk" has at the tap, now "task"',
    undoable: true,
    data: preference("muted_proactive_messages"),
    changedTo: [['{"openLoopIds":[],"kinds":["task"],"goalPlanIds":[]}']],
  },
  {
    name: "set a Schedule",
    tool: schedulesToolName,
    seed: [warsaw],
    input: () => reminder("Call Ana").input,
    line: 'Set Reminder "Call Ana", Thu 26 Nov 2099, 09:00',
    undoable: true,
    data: ownerSchedules,
    changedTo: [["Call Ana", "active", "2099-11-26T08:00:00.000Z"]],
  },
  {
    name: "change a Schedule",
    tool: schedulesToolName,
    seed: [warsaw, reminder("Call Ana")],
    input: ({ scheduleId }) => ({
      op: "change",
      scheduleId: scheduleId("Call Ana"),
      localDueTime: "2099-11-27T10:00",
    }),
    line: 'Change Reminder "Call Ana" due Fri 27 Nov 2099, 10:00',
    undoable: true,
    data: ownerSchedules,
    changedTo: [["Call Ana", "active", "2099-11-27T09:00:00.000Z"]],
  },
  {
    name: "set up a Routine",
    tool: routinesToolName,
    seed: [warsaw],
    input: () => ({
      op: "set_up",
      name: "Reading",
      checkInTime: "21:00",
    }),
    line: 'Set up the Routine "Reading" with a check-in daily at 21:00',
    undoable: true,
    data: "SELECT name FROM routines",
    changedTo: [["Reading"]],
  },
  {
    name: "disconnect a service",
    tool: connectionsToolName,
    seed: [],
    input: () => ({ op: "disconnect", connection: testMcpCatalogId }),
    line: "Disconnect Test server",
    undoable: false,
    data: "SELECT catalog_id FROM mcp_connections",
    changedTo: [],
    connected: true,
  },
];

const multiTurnTimeout = { timeout: 30_000 };

beforeEach(() => {
  resetFakes();
  fakeUntappedTools.add(connectionsToolName);
});

describe("each local change as an action", multiTurnTimeout, () => {
  it.each(cases.map((actionCase, index) => ({ ...actionCase, index })))(
    "offers, shows, and runs one time: $name",
    async ({ index, ...actionCase }) => {
      const userId = 120_000 + index;
      const ownerId = await ownerWith(
        userId,
        actionCase.seed,
        actionCase.connected
      );
      const before = await dataOf(ownerId, actionCase.data);
      const input = actionCase.input(await seededOf(ownerId));

      const proposal = await offer({ userId, ownerId }, actionCase.tool, input);
      const offered = await dataOf(ownerId, actionCase.data);
      const shown = fakeTelegram.sent.at(-1)?.body.text;
      const shownData = buttonsOf(proposal)[0]?.data ?? "";
      scriptModel([{ say: "It is done." }]);
      await pressData({ userId, ownerId }, shownData, proposal);
      const tapped = await dataOf(ownerId, actionCase.data);
      const modelCalls = fakeModel.doGenerateCalls.length;
      await pressData({ userId, ownerId }, shownData, proposal);

      expect(offered).toEqual(before);
      expect(shown).toBe(`Do it:\n- ${actionCase.line}`);
      expect(buttonTextsOf(proposal)).toEqual(
        actionCase.undoable ? ["Do it"] : ["Do it", "Reject", "Details"]
      );
      expect(tapped).toEqual(actionCase.changedTo);
      expect(tapped).not.toEqual(before);
      expect(await dataOf(ownerId, actionCase.data)).toEqual(tapped);
      expect(await actionRunsOf(ownerId)).toEqual([["executed"]]);
      expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
    }
  );

  it("refuses a call that only reads and an outcome tool", async () => {
    const userId = 9151;
    const ownerId = await ownerWith(userId, [], true);
    expect(
      await dataOf(ownerId, "SELECT catalog_id FROM mcp_connections")
    ).toEqual([[testMcpCatalogId]]);
    const refused: readonly (readonly [string, unknown, string])[] = [
      [settingsToolName, { op: "quiet_hours" }, unchangingActionRefusal],
      [settingsToolName, { op: "message_budget" }, unchangingActionRefusal],
      [notesToolName, { op: "open_loops" }, unchangingActionRefusal],
      [findMcpToolsToolName, { query: "pages" }, unchangingActionRefusal],
      [
        connectionsToolName,
        { op: "connect", connection: testMcpCatalogId },
        unchangingActionRefusal,
      ],
      [staySilentToolName, {}, notAnActionRefusal],
      [
        withdrawProposalToolName,
        { pendingApprovalId: "abcdefghijkl" },
        unchangingActionRefusal,
      ],
    ];
    scriptModel([
      {
        callTools: refused.map(([tool, input]) => ({
          tool: makeProposalToolName,
          input: offerOf("Do it", tool, input).input,
        })),
      },
      { say: "No offer." },
    ]);

    await say(userId, ownerId, "what should I change?");

    const outputs = toolOutputsOf(makeProposalToolName);
    expect(outputs).toHaveLength(refused.length);
    for (const [index, refusal] of refused.entries()) {
      expect(outputs[index]).toContain(JSON.stringify(refusal[2]).slice(1, -1));
    }
    expect(await proposalsOf(ownerId)).toEqual([]);
  });

  it("shows the input in Details and runs nothing on Reject for a change that the Owner cannot undo", async () => {
    const userId = 9152;
    const ownerId = await ownerWith(userId, []);
    const proposal = await offer({ userId, ownerId }, updateProfileToolName, {
      action: "add",
      kind: "fact",
      text: "Lives in Warsaw",
    });
    const modelCalls = fakeModel.doGenerateCalls.length;

    await telegramWebhook(
      pressUpdate({
        fromUserId: userId,
        data: `details:${proposal.pending_approval_id}`,
        messageId: Number(proposal.channel_message_id),
      })
    );
    await vi.waitFor(() => expect(fakeTelegram.documents).toHaveLength(1));
    await press({ userId, ownerId }, "reject", proposal);

    expect(fakeTelegram.documents[0]?.text).toContain("Lives in Warsaw");
    expect(await proposalsOf(ownerId)).toMatchObject([{ state: "rejected" }]);
    expect(await dataOf(ownerId, "SELECT * FROM profile_entries")).toEqual([]);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
  });

  it.each([
    {
      name: "a Schedule that stands as set",
      userId: 9161,
      setUp: [warsaw],
      direct: () => reminder("Call Ana"),
      actions: () => [reminder("Call Ana")],
      runs: [["executed"]],
      data: ownerSchedules,
      kept: [["Call Ana", "active", "2099-11-26T08:00:00.000Z"]],
    },
    {
      name: "a Note that an earlier action changed",
      userId: 9162,
      setUp: [warsaw],
      direct: () => task("buy milk"),
      actions: (previous: Record<string, unknown>) => [
        {
          tool: notesToolName,
          input: { op: "change", noteId: previous["noteId"], text: "buy oats" },
        },
        { tool: notesToolName, input: { op: "add", text: "buy milk" } },
      ],
      runs: [["executed"], ["failed"]],
      data: notes,
      kept: [["buy oats"]],
    },
  ])(
    "counts a repeat in one Turn as done only for $name",
    async ({ userId, setUp, direct, actions, runs, data, kept }) => {
      const ownerId = await ownerWith(userId, setUp);
      const call = direct();
      scriptModel([
        { callTool: call.tool, input: call.input },
        {
          callTool: makeProposalToolName,
          input: (previous) => ({
            choices: [{ name: "Do it", actions: actions(previous) }],
          }),
        },
        { say: "Here is my offer." },
      ]);
      await say(userId, ownerId, "do it and offer more");
      const [proposal] = await proposalsOf(ownerId);
      scriptModel([{ say: "That is the result." }]);

      await press({ userId, ownerId }, "choose0", proposal as ProposalRow);

      expect(await actionRunsOf(ownerId)).toEqual(runs);
      expect(await dataOf(ownerId, data)).toEqual(kept);
    }
  );

  it("keeps a Note that a Turn with outside text offered as Untrusted Content", async () => {
    const userId = 9170;
    const ownerId = await ownerWith(userId, []);
    scriptReviewer([{ answer: "allow" }]);
    scriptModel([
      { callTool: searchWebToolName, input: { query: "milk" } },
      offerOf("Keep it", notesToolName, { op: "add", text: "buy oat milk" }),
      { say: "Here is my offer." },
    ]);
    await say(userId, ownerId, "search for milk");
    const [proposal] = await proposalsOf(ownerId);
    scriptModel([{ say: "Kept." }]);

    await press({ userId, ownerId }, "choose0", proposal as ProposalRow);

    expect(
      await dataOf(ownerId, "SELECT text, trust_level FROM notes")
    ).toEqual([["buy oat milk", "untrusted"]]);
  });

  it("closes an open Proposal to disconnect a service that the Owner disconnected", async () => {
    const userId = 9154;
    const ownerId = await ownerWith(userId, [], true);
    const input = { op: "disconnect", connection: testMcpCatalogId };
    const proposal = await offer(
      { userId, ownerId },
      connectionsToolName,
      input
    );
    scriptModel([
      { callTool: connectionsToolName, input },
      { say: "Disconnected." },
    ]);
    await say(userId, ownerId, "disconnect it");
    const modelCalls = fakeModel.doGenerateCalls.length;

    await press({ userId, ownerId }, "choose0", proposal);

    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(expiredNotice);
    expect(await actionRunsOf(ownerId)).toEqual([]);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
  });
});
