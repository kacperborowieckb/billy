import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Option, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  expiredNotice,
  withdrawnNotice,
} from "../src/approval/approval-status.ts";
import {
  draftChoiceProposal,
  notAnActionRefusal,
  unchangingActionRefusal,
} from "../src/approval/draft-proposal.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../src/approval/proposal-tool-names.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import {
  callMcpToolToolName,
  connectMcpServerToolName,
  disconnectMcpConnectionToolName,
  findMcpToolsToolName,
} from "../src/mcp/mcp-tool-names.ts";
import { alwaysAskReview } from "../src/model-gateway/tool-approval.ts";
import {
  captureNoteToolName,
  noOwnerMessageMessage,
} from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { listOpenLoopsToolName } from "../src/notes/list-open-loops-tool.ts";
import { noteToolsFor } from "../src/notes/note-tools.ts";
import { Notes } from "../src/notes/notes.ts";
import { updateNoteToolName } from "../src/notes/update-note-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { TurnProgress } from "../src/personal-agent/turn-progress.ts";
import { identityPresetTexts } from "../src/preferences/identity-preset.ts";
import { proactiveMessageBudgetToolName } from "../src/preferences/proactive-message-budget-tool.ts";
import { quietHoursToolName } from "../src/preferences/quiet-hours-tool.ts";
import { setIdentityPresetToolName } from "../src/preferences/set-identity-preset-tool.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import {
  muteProactiveMessageToolName,
  nothingToMuteMessage,
} from "../src/proactive/mute-proactive-message-tool.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { ChangeUndos } from "../src/receipt/change-undos.ts";
import { changeRoutineToolName } from "../src/routine/change-routine-tool-name.ts";
import { cancelScheduleToolName } from "../src/schedule/cancel-schedule-tool.ts";
import { changeScheduleToolName } from "../src/schedule/change-schedule-tool.ts";
import { fixedFollowUpPrompt } from "../src/schedule/fixed-follow-up-prompt.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { Redactor } from "../src/tracing/redactor.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import {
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
    scheduleId: await idsBy("SELECT schedule_id AS id, text FROM schedules"),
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
    await say(userId, ownerId, "set this up");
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
  tool: setTimeZoneToolName,
  input: { timeZone: "Europe/Warsaw" },
};

const task = (text: string) => ({
  tool: captureNoteToolName,
  input: { text, openLoop: { kind: "task" } },
});

const reminder = (text: string) => ({
  tool: setScheduleToolName,
  input: {
    action: { _tag: "SendText", text },
    localDueTime: "2099-11-26T09:00",
    ownerAskedForSchedule: true,
  },
});

const notes = "SELECT text FROM notes ORDER BY text";

const noteLinks = "SELECT COUNT(*) FROM note_links";

const preference = (key: string) =>
  `SELECT value FROM owner_preferences WHERE key = '${key}'`;

const ownerSchedules =
  "SELECT text, state, next_due_at FROM schedules WHERE set_by = 'owner' ORDER BY text";

const milkChecks =
  "SELECT schedules.text AS schedule, state, notes.text AS note FROM schedules JOIN schedule_open_loops USING (schedule_id) JOIN notes ON notes.note_id = schedule_open_loops.note_id";

const cases: readonly ActionCase[] = [
  {
    name: "keep a Note",
    tool: captureNoteToolName,
    seed: [],
    input: () => ({ text: "buy milk" }),
    line: 'Keep Note "buy milk"',
    undoable: false,
    data: notes,
    changedTo: [["buy milk"]],
  },
  {
    name: "change a Note",
    tool: updateNoteToolName,
    seed: [task("buy milk")],
    input: ({ noteId }) => ({ noteId: noteId("buy milk"), text: "buy oats" }),
    line: 'Change Note "buy milk", new text "buy oats"',
    undoable: false,
    data: notes,
    changedTo: [["buy oats"]],
  },
  {
    name: "link two Notes",
    tool: updateNoteToolName,
    seed: [task("buy milk"), task("call Ana")],
    input: ({ noteId }) => ({
      noteId: noteId("buy milk"),
      linkedNoteIds: [noteId("call Ana")],
    }),
    line: 'Change Note "buy milk", link to Note "call Ana"',
    undoable: false,
    data: noteLinks,
    changedTo: [[1]],
  },
  {
    name: "close an Open Loop",
    tool: closeOpenLoopToolName,
    seed: [task("buy milk")],
    input: ({ noteId }) => ({ noteId: noteId("buy milk"), reason: "done" }),
    line: 'Close the Open Loop of Note "buy milk" as done',
    undoable: true,
    data: "SELECT open_loop_state FROM notes",
    changedTo: [["closed"]],
  },
  {
    name: "add to the Profile",
    tool: updateProfileToolName,
    seed: [],
    input: () => ({
      action: "add",
      kind: "fact",
      text: "Lives in Warsaw",
    }),
    line: 'Add to the Profile: "Lives in Warsaw"',
    undoable: false,
    data: "SELECT text FROM profile_entries",
    changedTo: [["Lives in Warsaw"]],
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
    undoable: false,
    data: "SELECT text FROM profile_entries",
    changedTo: [],
  },
  {
    name: "set the time zone",
    tool: setTimeZoneToolName,
    seed: [],
    input: () => ({ timeZone: "Europe/Warsaw" }),
    line: "Set the time zone to Europe/Warsaw",
    undoable: false,
    data: preference("time_zone"),
    changedTo: [['"Europe/Warsaw"']],
  },
  {
    name: "change the Quiet Hours",
    tool: quietHoursToolName,
    seed: [],
    input: () => ({ start: "21:00", end: "07:00" }),
    line: "Set the Quiet Hours from 21:00 to 07:00",
    undoable: true,
    data: preference("quiet_hours"),
    changedTo: [['{"start":"21:00","end":"07:00"}']],
  },
  {
    name: "change the Budget",
    tool: proactiveMessageBudgetToolName,
    seed: [],
    input: () => ({ sends: 1 }),
    line: "Set the Budget of Proactive Messages to 1 message a day",
    undoable: true,
    data: preference("proactive_message_budget"),
    changedTo: [["1"]],
  },
  {
    name: "set the Identity Preset",
    tool: setIdentityPresetToolName,
    seed: [],
    input: () => ({ preset: "sharp" }),
    line: `Set the Identity Preset to Sharp, for example "${identityPresetTexts.sharp.sample}"`,
    undoable: true,
    data: preference("identity_preset"),
    changedTo: [['"sharp"']],
  },
  {
    name: "mute the kind of an Open Loop",
    tool: muteProactiveMessageToolName,
    seed: [task("buy milk")],
    input: ({ noteId }) => ({
      action: "mute",
      scope: "kind",
      openLoopIds: [noteId("buy milk")],
    }),
    line: 'Mute all Open Loops of the kind that Note "buy milk" has at the tap, now "task"',
    undoable: true,
    data: preference("muted_proactive_messages"),
    changedTo: [['{"openLoopIds":[],"kinds":["task"]}']],
  },
  {
    name: "set a Schedule",
    tool: setScheduleToolName,
    seed: [warsaw],
    input: () => reminder("Call Ana").input,
    line: 'Set Reminder "Call Ana", Thu 26 Nov 2099, 09:00',
    undoable: true,
    data: ownerSchedules,
    changedTo: [["Call Ana", "active", "2099-11-26T08:00:00.000Z"]],
  },
  {
    name: "set a follow-up on an Open Loop",
    tool: setScheduleToolName,
    seed: [warsaw, task("buy milk")],
    input: ({ noteId }) => ({
      action: { _tag: "RunPrompt", prompt: "Check the milk" },
      localDueTime: "2099-11-26T09:00",
      openLoopIds: [noteId("buy milk")],
    }),
    line: 'Set a follow-up, Scheduled Task "Check the milk", Thu 26 Nov 2099, 09:00, for Note "buy milk"',
    undoable: true,
    data: "SELECT text FROM schedules JOIN schedule_open_loops USING (schedule_id)",
    changedTo: [["Check the milk"]],
  },
  {
    name: "change a Schedule",
    tool: changeScheduleToolName,
    seed: [warsaw, reminder("Call Ana")],
    input: ({ scheduleId }) => ({
      scheduleId: scheduleId("Call Ana"),
      localDueTime: "2099-11-27T10:00",
    }),
    line: 'Change Reminder "Call Ana" due Fri 27 Nov 2099, 10:00',
    undoable: false,
    data: ownerSchedules,
    changedTo: [["Call Ana", "active", "2099-11-27T09:00:00.000Z"]],
  },
  {
    name: "cancel a Schedule",
    tool: cancelScheduleToolName,
    seed: [warsaw, reminder("Call Ana")],
    input: ({ scheduleId }) => ({ scheduleId: scheduleId("Call Ana") }),
    line: 'Cancel Reminder "Call Ana"',
    undoable: true,
    data: ownerSchedules,
    changedTo: [["Call Ana", "cancelled", "2099-11-26T08:00:00.000Z"]],
  },
  {
    name: "set up a Routine",
    tool: changeRoutineToolName,
    seed: [warsaw],
    input: () => ({
      op: "set_up",
      values: { name: "Reading", checkInTime: "21:00" },
    }),
    line: 'Set up the Routine "Reading" with a daily check-in at 21:00',
    undoable: true,
    data: "SELECT name FROM routines",
    changedTo: [["Reading"]],
  },
  {
    name: "disconnect a service",
    tool: disconnectMcpConnectionToolName,
    seed: [],
    input: () => ({ connection: testMcpCatalogId }),
    line: "Disconnect Test server",
    undoable: false,
    data: "SELECT catalog_id FROM mcp_connections",
    changedTo: [],
    connected: true,
  },
];

const decodeProposalSchema = Schema.decodeUnknownSync(
  Schema.Struct({
    properties: Schema.Struct({
      choices: Schema.Struct({
        items: Schema.Struct({
          properties: Schema.Struct({
            actions: Schema.Struct({
              items: Schema.Struct({
                properties: Schema.Struct({
                  tool: Schema.Struct({ enum: Schema.Array(Schema.String) }),
                  input: Schema.Struct({
                    type: Schema.Literal("object"),
                    description: Schema.String,
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  })
);

const decodeToolFields = Schema.decodeUnknownSync(
  Schema.Struct({
    properties: Schema.Record(Schema.String, Schema.Unknown),
  })
);

const formLineOf = (description: string, toolName: string) => {
  const lines = description.split("\n");
  const header = lines.findIndex((line) => line.startsWith(`${toolName}: `));
  return header === -1 ? "" : (lines[header + 1] ?? "");
};

const multiTurnTimeout = { timeout: 30_000 };

beforeEach(() => {
  resetFakes();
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

  it("derives one short input form for each tool of the table, with every field of the tool", async () => {
    await ownerWith(9150, []);

    const tools = (fakeModel.doGenerateCalls.at(-1)?.tools ?? []).flatMap(
      (tool) => (tool.type === "function" ? [tool] : [])
    );
    const inputSchemaOf = (name: string) =>
      tools.find((tool) => tool.name === name)?.inputSchema;
    const proposalSchema = inputSchemaOf(makeProposalToolName);
    const { tool, input } =
      decodeProposalSchema(proposalSchema).properties.choices.items.properties
        .actions.items.properties;

    expect(tool.enum.toSorted()).toEqual(
      [
        ...new Set([
          ...cases.map((actionCase) => actionCase.tool),
          callMcpToolToolName,
        ]),
      ].toSorted()
    );
    for (const toolName of tool.enum) {
      const form = formLineOf(input.description, toolName);
      const fields = Object.keys(
        decodeToolFields(inputSchemaOf(toolName)).properties
      );
      expect(form).toMatch(/^input \{.*\}$/u);
      for (const field of fields) {
        expect(form).toMatch(new RegExp(`[{ ]${field}\\??: `, "u"));
      }
    }
    expect(formLineOf(input.description, setScheduleToolName)).toContain(
      'repeat?: {_tag: "Daily", time: string as HH:mm} | {_tag: "Weekly"'
    );
    expect(formLineOf(input.description, setScheduleToolName)).toContain(
      "localDueTime?: string as YYYY-MM-DDTHH:mm"
    );
  });

  it("refuses a call that only reads and an outcome tool", async () => {
    const userId = 9151;
    const ownerId = await ownerWith(userId, [], true);
    expect(
      await dataOf(ownerId, "SELECT catalog_id FROM mcp_connections")
    ).toEqual([[testMcpCatalogId]]);
    const refused: readonly (readonly [string, unknown, string])[] = [
      [quietHoursToolName, {}, unchangingActionRefusal],
      [proactiveMessageBudgetToolName, {}, unchangingActionRefusal],
      [listOpenLoopsToolName, {}, unchangingActionRefusal],
      [findMcpToolsToolName, { query: "pages" }, unchangingActionRefusal],
      [
        connectMcpServerToolName,
        { connection: testMcpCatalogId },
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

  it("refuses a mute with no target in a message that follows no Proactive Message", async () => {
    const userId = 9155;
    const ownerId = await ownerWith(userId, []);
    scriptModel([
      offerOf("Mute it", muteProactiveMessageToolName, { action: "mute" }),
      { say: "No offer." },
    ]);

    await say(userId, ownerId, "what should I change?");

    expect(toolOutputsOf(makeProposalToolName).at(-1)).toContain(
      JSON.stringify(nothingToMuteMessage).slice(1, -1)
    );
    expect(await proposalsOf(ownerId)).toEqual([]);
  });

  it("refuses to offer a new Note when no Owner message can be its source", async () => {
    const ownerId = await ownerWith(9156, []);

    const outcome = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(
          Effect.gen(function* draftEffect() {
            const tools = noteToolsFor(
              {
                notes: yield* Notes,
                undos: yield* ChangeUndos,
                progress: yield* TurnProgress,
                redactor: yield* Redactor,
                ownerTimeZone: Effect.succeed(Option.none()),
              },
              Option.none(),
              "turn-without-owner-message"
            );
            return yield* draftChoiceProposal(
              {
                turnEventId: "turn-without-owner-message",
                trustLevel: "owner",
                sourceConnections: [],
                tools,
                callReview: alwaysAskReview,
                expiryMillis: defaultBehaviorConfig.pendingApprovalExpiryMillis,
              },
              tools,
              {
                callId: "offer-call",
                name: makeProposalToolName,
                input: offerOf("Keep it", captureNoteToolName, {
                  text: "buy milk",
                }).input,
              }
            );
          }).pipe(Effect.provide(Redactor.layer([])))
        )
    );

    expect(outcome).toEqual({
      _tag: "Refused",
      reason: expect.stringContaining(noOwnerMessageMessage),
    });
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

  it("adds only Details to a menu with a change that the Owner cannot undo", async () => {
    const userId = 9157;
    const ownerId = await ownerWith(userId, []);
    scriptModel([
      {
        callTool: makeProposalToolName,
        input: {
          choices: [
            {
              name: "Fewer",
              actions: [
                { tool: proactiveMessageBudgetToolName, input: { sends: 1 } },
              ],
            },
            {
              name: "Remember it",
              actions: [
                {
                  tool: updateProfileToolName,
                  input: {
                    action: "add",
                    kind: "fact",
                    text: "Likes tea",
                  },
                },
              ],
            },
          ],
        },
      },
      { say: "Here is my offer." },
    ]);

    await say(userId, ownerId, "what should I change?");

    const [proposal] = await proposalsOf(ownerId);
    expect(buttonTextsOf(proposal as ProposalRow)).toEqual([
      "Fewer",
      "Remember it",
      "Details",
    ]);
  });

  it("runs a local change and a disconnect of one Choice one time each", async () => {
    const userId = 9158;
    const ownerId = await ownerWith(userId, [], true);
    scriptModel([
      {
        callTool: makeProposalToolName,
        input: {
          choices: [
            {
              name: "Do both",
              actions: [
                {
                  tool: updateProfileToolName,
                  input: {
                    action: "add",
                    kind: "fact",
                    text: "Likes tea",
                  },
                },
                {
                  tool: disconnectMcpConnectionToolName,
                  input: { connection: testMcpCatalogId },
                },
              ],
            },
          ],
        },
      },
      { say: "Here is my offer." },
    ]);
    await say(userId, ownerId, "what should I change?");
    const [proposal] = await proposalsOf(ownerId);
    scriptModel([{ say: "Both are done." }]);

    await press({ userId, ownerId }, "choose0", proposal as ProposalRow);
    await press({ userId, ownerId }, "choose0", proposal as ProposalRow);

    expect(await actionRunsOf(ownerId)).toEqual([["executed"], ["executed"]]);
    expect(await dataOf(ownerId, "SELECT text FROM profile_entries")).toEqual([
      ["Likes tea"],
    ]);
    expect(
      await dataOf(ownerId, "SELECT catalog_id FROM mcp_connections")
    ).toEqual([]);
    expect(await proposalsOf(ownerId)).toMatchObject([{ state: "executed" }]);
  });

  it.each([
    {
      name: "a Schedule that an earlier action moved",
      userId: 9160,
      setUp: [warsaw],
      direct: () => reminder("Call Ana"),
      actions: (previous: Record<string, unknown>) => [
        {
          tool: changeScheduleToolName,
          input: {
            scheduleId: previous["scheduleId"],
            localDueTime: "2099-11-27T10:00",
          },
        },
        reminder("Call Ana"),
      ],
      runs: [["executed"], ["failed"]],
      data: ownerSchedules,
      kept: [["Call Ana", "active", "2099-11-27T09:00:00.000Z"]],
    },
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
          tool: updateNoteToolName,
          input: { noteId: previous["noteId"], text: "buy oats" },
        },
        { tool: captureNoteToolName, input: { text: "buy milk" } },
      ],
      runs: [["executed"], ["failed"]],
      data: notes,
      kept: [["buy oats"]],
    },
    {
      name: "a Note kept with another Open Loop",
      userId: 9163,
      setUp: [warsaw],
      direct: () => ({
        tool: captureNoteToolName,
        input: { text: "buy milk" },
      }),
      actions: () => [task("buy milk")],
      runs: [["failed"]],
      data: "SELECT text, open_loop_state FROM notes",
      kept: [["buy milk", null]],
    },
    {
      name: "a Note that stands as kept",
      userId: 9164,
      setUp: [warsaw],
      direct: () => task("buy milk"),
      actions: () => [task("buy milk")],
      runs: [["executed"]],
      data: notes,
      kept: [["buy milk"]],
    },
    {
      name: "a follow-up that names one Open Loop two times",
      userId: 9165,
      setUp: [warsaw, task("buy milk")],
      direct: ({ noteId }: Seeded) => ({
        tool: setScheduleToolName,
        input: {
          action: {
            _tag: "RunPrompt",
            prompt: fixedFollowUpPrompt([noteId("buy milk")]),
          },
          localDueTime: "2099-11-26T09:00",
          openLoopIds: [noteId("buy milk"), noteId("buy milk")],
        },
      }),
      actions: (_: Record<string, unknown>, direct: SeedCall) => [direct],
      runs: [["executed"]],
      data: milkChecks,
      kept: [
        [
          expect.stringContaining("Check on these Open Loops"),
          "active",
          "buy milk",
        ],
      ],
    },
    {
      name: "a Note that differs only in case and spaces",
      userId: 9166,
      setUp: [warsaw],
      direct: () => task("buy milk"),
      actions: () => [task("Buy  Milk")],
      runs: [["executed"]],
      data: notes,
      kept: [["buy milk"]],
    },
  ])(
    "counts a repeat in one Turn as done only for $name",
    async ({ userId, setUp, direct, actions, runs, data, kept }) => {
      const ownerId = await ownerWith(userId, setUp);
      const call = direct(await seededOf(ownerId));
      scriptModel([
        { callTool: call.tool, input: call.input },
        {
          callTool: makeProposalToolName,
          input: (previous) => ({
            choices: [{ name: "Do it", actions: actions(previous, call) }],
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
      offerOf("Keep it", captureNoteToolName, { text: "buy oat milk" }),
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

  it("withdraws the Proposal when the Turn cancelled the same Schedule, so the tap changes nothing", async () => {
    const userId = 9153;
    const ownerId = await ownerWith(userId, [warsaw, reminder("Call Ana")]);
    const { scheduleId } = await seededOf(ownerId);
    const input = { scheduleId: scheduleId("Call Ana") };
    const proposal = await offer({ userId, ownerId }, changeScheduleToolName, {
      ...input,
      localDueTime: "2099-11-27T10:00",
    });
    scriptModel([
      { callTool: cancelScheduleToolName, input },
      { say: "Cancelled." },
    ]);
    await say(userId, ownerId, "cancel it");
    const before = await dataOf(ownerId, ownerSchedules);

    await press({ userId, ownerId }, "choose0", proposal);

    expect(await dataOf(ownerId, ownerSchedules)).toEqual(before);
    expect(await proposalsOf(ownerId)).toMatchObject([{ state: "withdrawn" }]);
    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(withdrawnNotice);
  });

  it("closes an open Proposal to disconnect a service that the Owner disconnected", async () => {
    const userId = 9154;
    const ownerId = await ownerWith(userId, [], true);
    const input = { connection: testMcpCatalogId };
    const proposal = await offer(
      { userId, ownerId },
      disconnectMcpConnectionToolName,
      input
    );
    scriptModel([
      { callTool: disconnectMcpConnectionToolName, input },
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
