import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";

import {
  callNamesOf,
  decodePendingApproval,
} from "../../src/approval/pending-approval.ts";
import { loadedToolNamesOf } from "../../src/deferred-tools/loaded-tools.ts";
import {
  currentInputOf,
  currentToolNameOf,
  withCurrentCalls,
} from "../../src/settings/earlier-setting-calls.ts";

const earlierCalls = [
  {
    toolName: "set_time_zone",
    input: { timeZone: "Europe/Warsaw" },
    current: { op: "time_zone", timeZone: "Europe/Warsaw" },
  },
  {
    toolName: "quiet_hours",
    input: { start: "22:30", end: "08:15" },
    current: { op: "quiet_hours", start: "22:30", end: "08:15" },
  },
  {
    toolName: "proactive_message_budget",
    input: { sends: 2 },
    current: { op: "message_budget", sends: 2 },
  },
  {
    toolName: "set_identity_preset",
    input: { preset: "professional" },
    current: { op: "identity_preset", preset: "professional" },
  },
  {
    toolName: "mute_proactive_message",
    input: { action: "mute", scope: "kind", openLoopIds: ["a"] },
    current: { op: "mutes", action: "mute", scope: "kind", openLoopIds: ["a"] },
  },
];

const storedApproval = {
  pendingApprovalId: "abcdefghijkl",
  turnEventId: "event-1",
  toolCallId: "call-1",
  fromFileText: false,
  trustLevel: "owner",
  state: "pending",
  createdAt: "2026-12-14T10:00:00.000Z",
  expiresAt: "2026-12-21T10:00:00.000Z",
  channel: "telegram",
  channelMessageId: "7",
  copyMessageIds: null,
  reminderMessageIds: null,
  answeredChannel: null,
  result: null,
  reviewerReason: null,
  origin: '{"_tag":"OwnerMessageBurst"}',
  recordIds: [],
};

const storedCard = (toolName: string, input: unknown) => ({
  ...storedApproval,
  kind: "approval",
  toolName,
  frozenInput: JSON.stringify(input),
  summary: "Change a setting",
  shortLine: null,
  ownerSummary: null,
  ownerDetails: null,
  answerLabels: null,
  expectedFingerprint: null,
  targetFingerprint: null,
  callClass: "Undoable",
  grantKind: null,
  grantTarget: null,
  grantBounds: null,
  serverQuestion: null,
  serverAnswer: null,
});

const storedActions = (kind: "choice_proposal" | "batch") => ({
  ...storedApproval,
  kind,
  selectedChoice: null,
  lineSelection: null,
  proposal: JSON.stringify({
    choices: [
      {
        name: "Change them",
        actions: earlierCalls.map(({ toolName, input }) => ({
          toolName,
          frozenInput: input,
          summary: "Change a setting",
          quick: true,
        })),
      },
    ],
  }),
});

describe("A stored call of a tool from before the settings tool", () => {
  it.each(earlierCalls)(
    "is a call of settings with the op of $toolName",
    ({ toolName, input, current }) => {
      expect(currentToolNameOf(toolName)).toBe("settings");
      expect(currentInputOf(toolName, input)).toStrictEqual(current);
      expect(decodePendingApproval(storedCard(toolName, input))).toMatchObject({
        toolName: "settings",
        frozenInput: current,
      });
    }
  );

  it.each(["choice_proposal", "batch"] as const)(
    "is a call of settings as an action of a %s",
    (kind) => {
      const approval = decodePendingApproval(storedActions(kind));

      expect(approval).toMatchObject({
        proposal: {
          choices: [
            {
              actions: earlierCalls.map(({ current }) => ({
                toolName: "settings",
                frozenInput: current,
              })),
            },
          ],
        },
      });
      expect(callNamesOf(approval)).toStrictEqual(
        earlierCalls.map(({ current }) => `settings (op ${current.op})`)
      );
    }
  );

  it("is a call of settings in the history, and its result too", () => {
    const history: readonly ModelMessage[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "quiet_hours" },
          {
            type: "tool-call",
            toolCallId: "call-1",
            toolName: "quiet_hours",
            input: { start: "22:30", end: "08:15" },
          },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call-1",
            toolName: "quiet_hours",
            output: { type: "json", value: { changed: true } },
          },
        ],
      },
    ];

    expect(history.map(withCurrentCalls)).toMatchObject([
      {
        content: [
          { type: "text", text: "quiet_hours" },
          {
            toolCallId: "call-1",
            toolName: "settings",
            input: { op: "quiet_hours", start: "22:30", end: "08:15" },
          },
        ],
      },
      { content: [{ toolCallId: "call-1", toolName: "settings" }] },
    ]);
  });

  it("is one load of settings, also when a load named several of the tools", () => {
    expect(
      loadedToolNamesOf({
        loaded: [
          { tool: "quiet_hours", by: "group" },
          { tool: "change_schedule", by: "name" },
          { tool: "set_time_zone", by: "group" },
        ],
      })
    ).toStrictEqual(["settings", "change_schedule"]);
  });

  it("leaves a call of each other tool as it is", () => {
    const other = {
      type: "tool-call",
      toolCallId: "c",
      toolName: "react",
      input: {},
    } as const;

    expect(currentToolNameOf("constructor")).toBe("constructor");
    expect(currentInputOf("react", other.input)).toBe(other.input);
    expect(
      withCurrentCalls({ role: "assistant", content: [other] })
    ).toStrictEqual({ role: "assistant", content: [other] });
  });
});
