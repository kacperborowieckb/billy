import type { ModelMessage, ToolResultPart } from "ai";
import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Option, Predicate } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { riskClasses, riskClassified } from "../src/approval/risk-class.ts";
import type { RiskClass, RiskClassified } from "../src/approval/risk-class.ts";
import {
  blockedCallReason,
  decisionAfterReview,
  gateDecisionOf,
  proposalDecisionAfterReview,
  untrustedCallToAnotherConnectionReason,
  reviewRefusedChangeWithoutOwnerReason,
  reviewAskedChangeWithoutOwnerReason,
  writeClassOf,
} from "../src/approval/tool-gate.ts";
import type {
  ApprovalMode,
  GateDecision,
  GatedTool,
  OwnerWordsRule,
  WriteClass,
} from "../src/approval/tool-gate.ts";
import { refusedByReviewReason } from "../src/auto-review/turn-review.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { agentTool } from "../src/model-gateway/agent-tool.ts";
import type { AgentTools } from "../src/model-gateway/agent-tool.ts";
import type { ModelStep } from "../src/model-gateway/model-step.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { agentToolServices } from "../src/personal-agent/agent-tool-services.ts";
import type { Burst } from "../src/personal-agent/burst.ts";
import { refusalOfOutcomeTool } from "../src/personal-agent/outcome-refusal.ts";
import { ownerMessageTools } from "../src/personal-agent/owner-message-tools.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { proactiveTools } from "../src/personal-agent/proactive-tools.ts";
import { scheduledTaskTools } from "../src/personal-agent/scheduled-task-tools.ts";
import {
  silenceAfterFailureMessage,
  staySilentTool,
  staySilentToolName,
} from "../src/personal-agent/stay-silent-tool.ts";
import type { UndoInverse } from "../src/receipt/undo-inverse.ts";
import { routineOps } from "../src/routine/change-routine-input.ts";
import type { RoutineOp } from "../src/routine/change-routine-input.ts";
import { fakeTurnServicesOf } from "./worker.ts";

const readTools = new Set([
  "search_notes",
  "list_linked_notes",
  "list_open_loops",
  "list_schedules",
  "routines",
  "find_mcp_tools",
  "call_mcp_tool",
  "connect_mcp_server",
  "connect_phone",
  "show_devices",
  "stay_silent",
  "react",
  "quiet_hours",
  "proactive_message_budget",
  "search_web",
  "withdraw_proposal",
  "end_onboarding_topic",
  "forget_preview",
]);

const expectedRiskClassOf = (toolName: string): RiskClass => {
  if (toolName === "make_proposal") {
    return "needsApproval";
  }
  return readTools.has(toolName) ? "read" : "change";
};

const burstOf = (forwardOrigin?: string): Burst => [
  {
    _tag: "OwnerMessage",
    eventId: "event-1",
    sequence: 1,
    receivedAt: "2026-11-21T09:00:00.000Z",
    state: "pending",
    channel: "telegram",
    channelUpdateId: "update-1",
    conversationId: "1",
    channelMessageId: "1",
    text: "hello",
    sentAt: "2026-11-21T09:00:00.000Z",
    ...(forwardOrigin === undefined ? {} : { forwardOrigin }),
  },
];

const everyToolSet = async (): Promise<Record<string, AgentTools>> =>
  runInDurableObject(
    await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make("risk-class-owner")
    ),
    (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* everyToolSetEffect() {
          const services = {
            ...(yield* agentToolServices),
            behavior: defaultBehaviorConfig,
          };
          return {
            ownerMessage: ownerMessageTools(burstOf(), services),
            forwardedMessage: ownerMessageTools(burstOf("Ana"), services),
            proactive: proactiveTools("event-1", services),
            scheduledTask: scheduledTaskTools("event-1", services),
          };
        }).pipe(
          Effect.provide(
            fakeTurnServicesOf(OwnerIdSchema.make("risk-class-owner"))
          )
        )
      )
  );

const gatedTool = (tool: RiskClassified, hasCodeWrittenInput = false) => ({
  ...tool,
  marksItsWorkUntrusted: () => false,
  writesOnlyFromOwnerWords: false,
  hasCodeWrittenInput,
  outsideDestinationsOf: () => [],
  sendsOnlyBoundedValues: () => false,
  isUndoable: () => false,
  storesStandingInstruction: () => false,
  followUpOf: () => Option.none(),
});

const WideInput = z.object({ wide: z.boolean() });

const isWideInput = (value: unknown): value is z.infer<typeof WideInput> =>
  WideInput.safeParse(value).success;

describe("Risk Class", () => {
  it("is declared by every tool in every tool set, read for reading tools, outcome tools, and withdraw_proposal, needsApproval for make_proposal, and change for the rest", async () => {
    const toolSets = await everyToolSet();

    for (const [toolSetName, tools] of Object.entries(toolSets)) {
      expect(Object.keys(tools).length, toolSetName).toBeGreaterThan(0);
      for (const [toolName, tool] of Object.entries(tools)) {
        const where = `${toolName} in ${toolSetName}`;
        expect(riskClasses, where).toContain(tool.riskClass);
        expect(tool.riskClass, where).toBe(expectedRiskClassOf(toolName));
      }
    }
  });

  it("offers forget_preview in the tool sets of the main Conversation, and in no Side Session tool set", async () => {
    const toolSets = await everyToolSet();

    for (const toolSetName of ["ownerMessage", "forwardedMessage"]) {
      expect(Object.keys(toolSets[toolSetName] ?? {}), toolSetName).toContain(
        "forget_preview"
      );
    }
    for (const toolSetName of ["proactive", "scheduledTask"]) {
      expect(
        Object.keys(toolSets[toolSetName] ?? {}),
        toolSetName
      ).not.toContain("forget_preview");
    }
  });

  it("is read for quiet_hours and proactive_message_budget with no value to change, and change otherwise", async () => {
    const { ownerMessage } = await everyToolSet();
    const quietHours = ownerMessage?.["quiet_hours"];
    const budget = ownerMessage?.["proactive_message_budget"];

    expect(quietHours?.riskClassOf({})).toBe("read");
    expect(quietHours?.riskClassOf({ start: "22:00" })).toBe("change");
    expect(quietHours?.riskClassOf({ start: "22:00", end: "07:00" })).toBe(
      "change"
    );
    expect(budget?.riskClassOf({})).toBe("read");
    expect(budget?.riskClassOf({ sends: 3 })).toBe("change");
  });

  it("stays the declared class for an input that does not match the input schema", () => {
    const tool = riskClassified("read", {
      isInput: isWideInput,
      of: () => "needsApproval",
    });

    expect(tool.riskClassOf(null)).toBe("read");
    expect(tool.riskClassOf({ wide: "yes" })).toBe("read");
  });

  it("is never lowered by the input function", () => {
    const tool = riskClassified("blocked", {
      isInput: Predicate.isNotUndefined,
      of: () => "read",
    });

    expect(tool.riskClassOf({})).toBe("blocked");
    expect(
      gateDecisionOf({
        tool: gatedTool(tool),
        input: {},
        trustLevel: "owner",
        sourceConnections: [],
        approvalMode: "AskOwner",
      })
    ).toEqual({
      _tag: "Deny",
      reason: blockedCallReason,
      code: "blocked_tool",
    });
  });
});

const expectedDecision = {
  owner: {
    read: { _tag: "Run" },
    change: { _tag: "Run" },
    needsApproval: { _tag: "AskOwner" },
    blocked: { _tag: "Deny", reason: blockedCallReason, code: "blocked_tool" },
  },
  untrusted: {
    read: { _tag: "Run" },
    change: { _tag: "AskReviewer" },
    needsApproval: { _tag: "AskOwner" },
    blocked: { _tag: "Deny", reason: blockedCallReason, code: "blocked_tool" },
  },
} as const;

describe("The gate", () => {
  it("decides each Risk Class from the Trust Level of the Turn", () => {
    for (const trustLevel of ["owner", "untrusted"] as const) {
      for (const riskClass of riskClasses) {
        const decision = gateDecisionOf({
          tool: gatedTool(riskClassified(riskClass)),
          input: {},
          trustLevel,
          sourceConnections: [],
          approvalMode: "AskOwner",
        });
        expect(decision, `${riskClass} in ${trustLevel}`).toEqual(
          expectedDecision[trustLevel][riskClass]
        );
      }
    }
  });

  it("runs a change call of a tool that marks its work untrusted in an untrusted Turn, and asks for any higher class", () => {
    const tool = {
      ...gatedTool(
        riskClassified("change", {
          isInput: isWideInput,
          of: (input) => (input.wide ? "needsApproval" : "change"),
        })
      ),
      marksItsWorkUntrusted: () => true,
    };
    const untrustedCall = {
      tool,
      sourceConnections: [],
      trustLevel: "untrusted",
      approvalMode: "AskOwner",
    } as const;

    expect(
      gateDecisionOf({ ...untrustedCall, input: { wide: false } })
    ).toEqual({ _tag: "RunMarkedUntrusted" });
    expect(gateDecisionOf({ ...untrustedCall, input: { wide: true } })).toEqual(
      {
        _tag: "AskOwner",
      }
    );
  });
});

const approvalModes = ["AskOwner", "Propose", "Unavailable"] as const;

const writeToolOf = (
  writeClass: WriteClass,
  riskClass: RiskClass = "change",
  hasCodeWrittenInput = false
) => ({
  ...gatedTool(riskClassified(riskClass), hasCodeWrittenInput),
  isUndoable: () =>
    writeClass === "undoable_local" || writeClass === "standing_instruction",
  storesStandingInstruction: () => writeClass === "standing_instruction",
  changesRoutine: () => writeClass === "routine_change",
  followUpOf: () => Option.none(),
  outsideDestinationsOf: () =>
    writeClass === "outbound" ? ["connection-a"] : [],
});

const tagsOf = (
  tool: GatedTool,
  trustLevel: "owner" | "untrusted"
): readonly GateDecision["_tag"][] =>
  approvalModes.map(
    (approvalMode) =>
      gateDecisionOf({
        tool,
        input: {},
        trustLevel,
        sourceConnections: ["connection-a"],
        approvalMode,
      })._tag
  );

describe("The gate by write class", () => {
  it.each<{
    writeClass: WriteClass;
    owner: readonly GateDecision["_tag"][];
    untrusted: readonly GateDecision["_tag"][];
  }>([
    {
      writeClass: "undoable_local",
      owner: ["Run", "Run", "Run"],
      untrusted: [
        "RunUndoableChange",
        "RunUndoableChange",
        "RunUndoableChange",
      ],
    },
    {
      writeClass: "standing_instruction",
      owner: ["Run", "Run", "Run"],
      untrusted: ["AskReviewer", "AskReviewer", "AskReviewer"],
    },
    {
      writeClass: "irreversible_local",
      owner: ["Run", "Run", "Run"],
      untrusted: ["AskReviewer", "AskReviewer", "AskReviewer"],
    },
    {
      writeClass: "routine_change",
      owner: ["AskOwner", "AskOwner", "Deny"],
      untrusted: ["AskOwner", "AskOwner", "Deny"],
    },
    {
      writeClass: "outbound",
      owner: ["Run", "AskOwner", "Deny"],
      untrusted: ["AskReviewer", "AskOwner", "Deny"],
    },
  ])(
    "decides a $writeClass change call for each Trust Level and approval mode",
    ({ writeClass, owner, untrusted }) => {
      const tool = writeToolOf(writeClass);

      expect(writeClassOf(tool, {})).toBe(writeClass);
      expect(tagsOf(tool, "owner")).toEqual(owner);
      expect(tagsOf(tool, "untrusted")).toEqual(untrusted);
    }
  );

  it.each<{
    rule: OwnerWordsRule;
    owner: GateDecision["_tag"];
    untrusted: GateDecision["_tag"];
  }>([
    { rule: "RunsAtOnce", owner: "Run", untrusted: "RunInOwnerWords" },
    {
      rule: "RunsWhenValuesInWords",
      owner: "Run",
      untrusted: "CheckOwnerWords",
    },
    { rule: "AsksOwner", owner: "Run", untrusted: "AskOwner" },
  ])(
    "decides a routine_change call in the Owner's own words by its rule $rule",
    ({ rule, owner, untrusted }) => {
      const tool = {
        ...writeToolOf("routine_change"),
        ownerWordsRuleOf: () => rule,
      };
      const decisionIn = (trustLevel: "owner" | "untrusted") =>
        gateDecisionOf({
          tool,
          input: {},
          trustLevel,
          sourceConnections: [],
          approvalMode: "AskOwner",
          ownerWords: "help me read 20 minutes a day",
        })._tag;

      expect(decisionIn("owner")).toBe(owner);
      expect(decisionIn("untrusted")).toBe(untrusted);
    }
  );

  it("runs a Routine log with no Owner words marked untrusted, also in an owner run, so it writes drafts", () => {
    const tool = {
      ...writeToolOf("irreversible_local"),
      marksItsWorkUntrusted: () => true,
      ownerWordsRuleOf: (): OwnerWordsRule => "LogsValuesInWords",
    };
    const call = {
      tool,
      input: {},
      sourceConnections: [],
      approvalMode: "AskOwner",
    } as const;

    expect(gateDecisionOf({ ...call, trustLevel: "owner" })).toEqual({
      _tag: "RunMarkedUntrusted",
    });
    expect(
      gateDecisionOf({ ...call, trustLevel: "owner", ownerWords: "ran 5k" })
    ).toEqual({ _tag: "Run" });
  });

  it("passes the Owner's words to a call that marks its work untrusted, and only in a Turn with Owner words", () => {
    const tool = {
      ...writeToolOf("irreversible_local"),
      marksItsWorkUntrusted: () => true,
    };
    const call = {
      tool,
      input: {},
      trustLevel: "untrusted",
      sourceConnections: [],
      approvalMode: "AskOwner",
    } as const;

    expect(gateDecisionOf({ ...call, ownerWords: "ran 5k" })).toEqual({
      _tag: "RunMarkedUntrusted",
      ownerWords: "ran 5k",
    });
    expect(gateDecisionOf(call)).toEqual({ _tag: "RunMarkedUntrusted" });
  });

  it("runs a change that writes only from the words of the Owner, also when it stores a Standing Instruction", () => {
    const tool = {
      ...writeToolOf("standing_instruction"),
      writesOnlyFromOwnerWords: true,
    };

    expect(tagsOf(tool, "untrusted")).toEqual(["Run", "Run", "Run"]);
  });

  it.each<{
    writeClass: WriteClass;
    untrusted: readonly GateDecision["_tag"][];
  }>([
    {
      writeClass: "undoable_local",
      untrusted: [
        "RunUndoableChange",
        "RunCodeWrittenInput",
        "RunCodeWrittenInput",
      ],
    },
    {
      writeClass: "standing_instruction",
      untrusted: ["AskReviewer", "RunCodeWrittenInput", "RunCodeWrittenInput"],
    },
  ])(
    "keeps the code-written input of a $writeClass call in a run that cannot ask",
    ({ writeClass, untrusted }) => {
      expect(
        tagsOf(writeToolOf(writeClass, "change", true), "untrusted")
      ).toEqual(untrusted);
    }
  );

  it("takes the write class of each local change from the declarations of its tool", async () => {
    const { ownerMessage } = await everyToolSet();
    const classOf = (toolName: string, input: unknown) => {
      const tool = ownerMessage?.[toolName];
      return tool === undefined ? undefined : writeClassOf(tool, input);
    };
    const runPrompt = { _tag: "RunPrompt", prompt: "List my tasks" };
    const due = { localDueTime: "2099-01-01T09:00" };

    expect({
      close: classOf("close_open_loop", { noteId: "a", reason: "done" }),
      reminder: classOf("set_schedule", {
        action: { _tag: "SendText", text: "Pay Ana" },
        ...due,
      }),
      mute: classOf("mute_proactive_message", { action: "mute" }),
      unmute: classOf("mute_proactive_message", { action: "undo" }),
      quietHours: classOf("quiet_hours", { start: "22:00", end: "07:00" }),
      budget: classOf("proactive_message_budget", { sends: 2 }),
      preset: classOf("set_identity_preset", { preset: "cheeky" }),
      prompt: classOf("set_schedule", { action: runPrompt, ...due }),
      newPrompt: classOf("change_schedule", {
        scheduleId: "a",
        action: runPrompt,
      }),
      newTime: classOf("change_schedule", { scheduleId: "a", ...due }),
      cancel: classOf("cancel_schedule", { scheduleId: "a" }),
      noteEdit: classOf("update_note", { noteId: "a", text: "b" }),
      timeZone: classOf("set_time_zone", { timeZone: "Europe/Warsaw" }),
      profileRemoval: classOf("update_profile", {
        action: "remove",
        entryId: "a",
      }),
      habit: classOf("learn_style", {}),
      routine: classOf("change_routine", { op: "set_up", values: {} }),
      routineLog: classOf("change_routine", { op: "log", values: {} }),
      routinePause: classOf("change_routine", { op: "pause", values: {} }),
      routineCorrection: classOf("change_routine", {
        op: "correct",
        values: {},
      }),
      routineConfirm: classOf("change_routine", { op: "confirm", values: {} }),
      linkedCapture: classOf("capture_note", {
        text: "b",
        linkedNoteIds: ["a"],
      }),
    }).toEqual({
      close: "undoable_local",
      reminder: "undoable_local",
      mute: "undoable_local",
      unmute: "undoable_local",
      quietHours: "undoable_local",
      budget: "undoable_local",
      preset: "undoable_local",
      prompt: "standing_instruction",
      newPrompt: "standing_instruction",
      newTime: "undoable_local",
      cancel: "undoable_local",
      noteEdit: "undoable_local",
      timeZone: "undoable_local",
      profileRemoval: "standing_instruction",
      habit: "standing_instruction",
      routine: "routine_change",
      routineLog: "undoable_local",
      routinePause: "routine_change",
      routineCorrection: "routine_change",
      routineConfirm: "routine_change",
      linkedCapture: "undoable_local",
    });
  });
});

type Reversal = UndoInverse["_tag"] | "cannot be undone";

interface LocalChange {
  readonly input: unknown;
  readonly reversal: Reversal;
}

const routineReversals: Readonly<Record<RoutineOp, UndoInverse["_tag"]>> = {
  set_up: "DeleteRoutine",
  log: "RestoreEntries",
  correct: "RestoreEntries",
  delete_entry: "RestoreEntries",
  confirm: "RestoreEntries",
  change: "RestoreRoutine",
  pause: "RestoreRoutine",
  hold: "RestoreRoutine",
  resume: "RestoreRoutine",
  coaching: "RestoreCoaching",
};

const dueTime = { localDueTime: "2099-01-01T09:00" };

const localChanges: Readonly<Record<string, readonly LocalChange[]>> = {
  capture_note: [{ input: { text: "a" }, reversal: "RemoveNote" }],
  update_note: [{ input: { noteId: "a", text: "b" }, reversal: "RestoreNote" }],
  close_open_loop: [
    { input: { noteId: "a", reason: "done" }, reversal: "ReopenOpenLoop" },
  ],
  set_schedule: [
    {
      input: { action: { _tag: "SendText", text: "a" }, ...dueTime },
      reversal: "CancelSchedule",
    },
    {
      input: { action: { _tag: "RunPrompt", prompt: "a" }, ...dueTime },
      reversal: "CancelSchedule",
    },
  ],
  change_schedule: [
    { input: { scheduleId: "a", ...dueTime }, reversal: "RestoreScheduleEdit" },
  ],
  cancel_schedule: [
    { input: { scheduleId: "a" }, reversal: "RestoreSchedule" },
  ],
  set_time_zone: [
    { input: { timeZone: "Europe/Warsaw" }, reversal: "RestoreTimeZone" },
  ],
  update_profile: [
    {
      input: { action: "remove", entryId: "a" },
      reversal: "RestoreProfileEntry",
    },
  ],
  learn_style: [{ input: {}, reversal: "RestoreStyleRules" }],
  mute_proactive_message: [
    { input: { action: "mute" }, reversal: "RestorePreference" },
    { input: { action: "undo" }, reversal: "RestorePreference" },
  ],
  quiet_hours: [
    { input: { start: "22:00", end: "07:00" }, reversal: "RestorePreference" },
  ],
  proactive_message_budget: [
    { input: { sends: 2 }, reversal: "RestorePreference" },
  ],
  set_identity_preset: [
    { input: { preset: "cheeky" }, reversal: "RestorePreference" },
  ],
  change_routine: routineOps.map((op) => ({
    input: { op, values: {} },
    reversal: routineReversals[op],
  })),
  disconnect_mcp_connection: [
    { input: { connection: "a" }, reversal: "cannot be undone" },
  ],
  undo_receipt_item: [
    { input: { itemId: "u1" }, reversal: "cannot be undone" },
  ],
};

const toolsWithNoLocalChange = new Set(
  [...readTools, "make_proposal"].filter(
    (toolName) => !Object.hasOwn(localChanges, toolName)
  )
);

const toolsThatStoreAnInverseWithoutDeclaringIt = new Set(["learn_style"]);

describe("Every local change", () => {
  it("has an inverse or is declared as a change that cannot be undone", async () => {
    const toolSets = await everyToolSet();

    for (const [toolSetName, tools] of Object.entries(toolSets)) {
      for (const [toolName, tool] of Object.entries(tools)) {
        const where = `${toolName} in ${toolSetName}`;
        if (toolsWithNoLocalChange.has(toolName)) {
          continue;
        }
        const changes = localChanges[toolName] ?? [];
        expect(changes, where).not.toEqual([]);
        for (const { input, reversal } of changes) {
          const call = `${where} with ${JSON.stringify(input)}`;
          const writeClass = writeClassOf(tool, input);
          expect(tool.riskClassOf(input), call).toBe("change");
          expect(tool.cannotBeUndone === true, call).toBe(
            reversal === "cannot be undone"
          );
          if (reversal === "cannot be undone") {
            expect(writeClass, call).toBe("irreversible_local");
            expect(tool.isUndoable(input), call).toBe(false);
          } else if (!toolsThatStoreAnInverseWithoutDeclaringIt.has(toolName)) {
            expect(
              tool.isUndoable(input) || writeClass === "routine_change",
              call
            ).toBe(true);
          }
        }
      }
    }
  });
});

const sideSessionCall = (
  trustLevel: "owner" | "untrusted",
  hasCodeWrittenInput: boolean
) => ({
  tool: gatedTool(riskClassified("change"), hasCodeWrittenInput),
  input: {},
  trustLevel,
  sourceConnections: [],
  approvalMode: "Unavailable" as const,
});

describe("The gate in a Turn that cannot ask the Owner for Approval", () => {
  it.each(["untrusted"] as const)(
    "runs a change call of an %s Side Session with the input that code writes, when the tool has one",
    (trustLevel) => {
      expect(gateDecisionOf(sideSessionCall(trustLevel, true))).toEqual({
        _tag: "RunCodeWrittenInput",
      });
    }
  );

  it("runs a change call of an owner Side Session with the input of the model, when the tool has no code-written input", () => {
    expect(gateDecisionOf(sideSessionCall("owner", false))).toEqual({
      _tag: "Run",
    });
  });

  it("sends a change call of an untrusted Side Session to the reviewer, when the tool has no code-written input", () => {
    expect(gateDecisionOf(sideSessionCall("untrusted", false))).toEqual({
      _tag: "AskReviewer",
    });
  });
});

interface OutsideCall {
  readonly riskClass: RiskClass;
  readonly trustLevel?: "owner" | "untrusted";
  readonly sourceConnections?: readonly string[];
  readonly approvalMode?: ApprovalMode;
}

const callToB = ({
  riskClass,
  trustLevel = "untrusted",
  sourceConnections = ["connection-a"],
  approvalMode = "AskOwner",
}: OutsideCall) => ({
  tool: {
    ...gatedTool(riskClassified(riskClass)),
    outsideDestinationsOf: () => ["connection-b"],
  },
  input: {},
  trustLevel,
  sourceConnections,
  approvalMode,
});

describe("The gate for a call that sends data outside", () => {
  it.each(["read", "needsApproval"] as const)(
    "asks the Owner for a %s call of an untrusted Turn to a Connection that is not a source",
    (riskClass) => {
      expect(gateDecisionOf(callToB({ riskClass }))).toEqual({
        _tag: "AskOwner",
      });
    }
  );

  it.each(["Propose"] as const)(
    "denies a read call of an untrusted Turn to a Connection that is not a source, in the mode %s",
    (approvalMode) => {
      expect(
        gateDecisionOf(callToB({ riskClass: "read", approvalMode }))
      ).toEqual({
        _tag: "Deny",
        reason: untrustedCallToAnotherConnectionReason,
        code: "other_connection",
      });
    }
  );

  it("denies a blocked call with the blocked reason", () => {
    expect(gateDecisionOf(callToB({ riskClass: "blocked" }))).toEqual({
      _tag: "Deny",
      reason: blockedCallReason,
      code: "blocked_tool",
    });
  });

  it.each(riskClasses)(
    "decides a %s call to a source Connection as it decides a call that sends nothing outside",
    (riskClass) => {
      const call = callToB({
        riskClass,
        sourceConnections: ["connection-a", "connection-b"],
      });

      expect(gateDecisionOf(call)).toEqual(
        expectedDecision.untrusted[riskClass]
      );
    }
  );

  it.each(riskClasses)(
    "changes nothing for a %s call of an owner Turn",
    (riskClass) => {
      const call = callToB({ riskClass, trustLevel: "owner" });

      expect(gateDecisionOf(call)).toEqual(expectedDecision.owner[riskClass]);
    }
  );
});

const boundedCallToB = (call: OutsideCall) => {
  const { tool, ...rest } = callToB(call);
  return { ...rest, tool: { ...tool, sendsOnlyBoundedValues: () => true } };
};

describe("The gate for a call that sends only Bounded values outside", () => {
  it.each(["AskOwner"] as const)(
    "runs a read call of an untrusted Turn to a Connection that is not a source, in the mode %s",
    (approvalMode) => {
      expect(
        gateDecisionOf(boundedCallToB({ riskClass: "read", approvalMode }))
      ).toEqual({ _tag: "RunBoundedRead" });
    }
  );

  it.each(["change", "needsApproval", "blocked"] as const)(
    "decides a %s call as it decides a call with a text argument, in each mode",
    (riskClass) => {
      for (const approvalMode of [
        "AskOwner",
        "Propose",
        "Unavailable",
      ] as const) {
        const call = { riskClass, approvalMode };

        expect(gateDecisionOf(boundedCallToB(call))).toEqual(
          gateDecisionOf(callToB(call))
        );
      }
    }
  );

  it("names no other path for a read call that runs without the rule", () => {
    for (const call of [
      boundedCallToB({ riskClass: "read", trustLevel: "owner" }),
      boundedCallToB({
        riskClass: "read",
        sourceConnections: ["connection-b"],
      }),
    ]) {
      expect(gateDecisionOf(call)).toEqual({ _tag: "Run" });
    }
  });
});

const deniedAsBlocked = {
  _tag: "Deny",
  reason: blockedCallReason,
  code: "blocked_tool",
} as const;

describe("The gate for an outside write when the Owner is not present", () => {
  it.each(["change"] as const)(
    "asks the Owner for a %s call of a Turn that proposes, at every Trust Level, to a source and to another destination",
    (riskClass) => {
      for (const trustLevel of ["owner", "untrusted"] as const) {
        for (const sourceConnections of [[], ["connection-b"]]) {
          expect(
            gateDecisionOf(
              callToB({
                riskClass,
                trustLevel,
                sourceConnections,
                approvalMode: "Propose",
              })
            )
          ).toEqual({ _tag: "AskOwner" });
        }
      }
    }
  );

  it.each(["change"] as const)(
    "denies a %s call in a Turn that cannot ask, at every Trust Level",
    (riskClass) => {
      for (const trustLevel of ["owner", "untrusted"] as const) {
        expect(
          gateDecisionOf(
            callToB({ riskClass, trustLevel, approvalMode: "Unavailable" })
          )
        ).toEqual(deniedAsBlocked);
      }
    }
  );

  it.each(["Propose"] as const)(
    "runs a read call and denies a blocked call of an owner Turn in the mode %s",
    (approvalMode) => {
      const ownerCall = (riskClass: RiskClass) =>
        gateDecisionOf(
          callToB({ riskClass, trustLevel: "owner", approvalMode })
        );

      expect(ownerCall("read")).toEqual({ _tag: "Run" });
      expect(ownerCall("blocked")).toEqual(deniedAsBlocked);
    }
  );
});

describe("The gate after Auto-review", () => {
  it("runs an allowed call, asks the Owner with the reason of the reviewer, and denies a refused call", () => {
    expect(decisionAfterReview({ _tag: "Allow" }, "AskOwner")).toEqual({
      _tag: "Run",
    });
    expect(
      decisionAfterReview({ _tag: "Ask", reason: "Not clear" }, "AskOwner")
    ).toEqual({ _tag: "AskOwner", reviewerReason: "Not clear" });
    expect(decisionAfterReview({ _tag: "Ask" }, "AskOwner")).toEqual({
      _tag: "AskOwner",
    });
    expect(
      decisionAfterReview({ _tag: "Refuse", reason: "Refused" }, "AskOwner")
    ).toEqual({ _tag: "Deny", reason: "Refused", code: "review_refused" });
  });

  it("never runs a reviewed Proposal, drafts it after allow and after ask with its reason, and denies it after refuse", () => {
    expect(proposalDecisionAfterReview({ _tag: "Allow" })).toEqual({
      _tag: "AskOwner",
    });
    expect(
      proposalDecisionAfterReview({ _tag: "Ask", reason: "Not clear" })
    ).toEqual({ _tag: "AskOwner", reviewerReason: "Not clear" });
    expect(proposalDecisionAfterReview({ _tag: "Ask" })).toEqual({
      _tag: "AskOwner",
    });
    expect(
      proposalDecisionAfterReview({ _tag: "Refuse", reason: "Refused" })
    ).toEqual({ _tag: "Deny", reason: "Refused", code: "review_refused" });
  });

  it.each(["Propose"] as const)(
    "only runs an allowed call in the mode %s, and suggests an offer only when the reviewer asks",
    (approvalMode) => {
      expect(decisionAfterReview({ _tag: "Allow" }, approvalMode)).toEqual({
        _tag: "Run",
      });
      expect(
        decisionAfterReview({ _tag: "Ask", reason: "Not clear" }, approvalMode)
      ).toEqual({
        _tag: "Deny",
        reason: reviewAskedChangeWithoutOwnerReason,
        code: "review_asked_without_owner",
      });
      expect(
        decisionAfterReview({ _tag: "Refuse", reason: "Refused" }, approvalMode)
      ).toEqual({
        _tag: "Deny",
        reason: reviewRefusedChangeWithoutOwnerReason,
        code: "review_refused",
      });
    }
  );

  it("tells the model to offer a change that the reviewer asks about, and never a refused one", () => {
    expect(reviewAskedChangeWithoutOwnerReason).toContain(
      "When the fix is clear, offer the change with make_proposal."
    );
    for (const reason of [
      reviewRefusedChangeWithoutOwnerReason,
      refusedByReviewReason(undefined),
    ]) {
      expect(reason).toContain("do not offer it");
    }
  });
});

const WordInput = z.object({ word: z.string() });

const isWordInput = (value: unknown): value is z.infer<typeof WordInput> =>
  WordInput.safeParse(value).success;

const readWordTool = (
  riskClassOf?: (input: z.infer<typeof WordInput>) => RiskClass
) =>
  riskClassOf === undefined
    ? agentTool({
        description: "Read a word",
        inputSchema: WordInput,
        riskClass: "read",
        execute: ({ word }) => Effect.succeed({ word }),
      })
    : agentTool({
        description: "Read a word",
        inputSchema: WordInput,
        riskClass: "read",
        riskClassOfInput: { isInput: isWordInput, of: riskClassOf },
        approvalSummary: {
          isInput: isWordInput,
          of: ({ word }) => Effect.succeed(`Read the word "${word}"`),
        },
        execute: ({ word }) => Effect.succeed({ word }),
      });

const refusalTools = {
  peek: readWordTool(({ word }) => (word === "secret" ? "blocked" : "read")),
  look: readWordTool(),
  [staySilentToolName]: staySilentTool,
};

const failedCall = (
  toolName: keyof typeof refusalTools,
  word: string,
  output: ToolResultPart["output"]
): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [
      { type: "tool-call", toolCallId: "call-1", toolName, input: { word } },
    ],
  },
  {
    role: "tool",
    content: [{ type: "tool-result", toolCallId: "call-1", toolName, output }],
  },
];

const deniedOutput = {
  type: "execution-denied",
  reason: blockedCallReason,
} as const;

const errorOutput = { type: "error-text", value: "The store is down" } as const;

const stepWith = (responseMessages: readonly ModelMessage[]): ModelStep => ({
  calledAtMillis: 0,
  usage: {
    inputTokens: undefined,
    outputTokens: undefined,
    cachedInputTokens: undefined,
    costUsd: undefined,
  },
  toolCalls: [],
  responseMessages,
});

const silenceRefusalAfter = async (
  ownerId: string,
  calls: {
    readonly inThisRun?: readonly ModelMessage[];
    readonly recorded?: readonly ModelMessage[];
  }
) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        refusalOfOutcomeTool({
          eventId: "event-1",
          name: staySilentToolName,
          steps:
            calls.inThisRun === undefined ? [] : [stepWith(calls.inThisRun)],
          earlierMessages: calls.recorded ?? [],
          tools: refusalTools,
          approvalWaits: false,
          textReplyNeeded: false,
          unallowedChanges: new Set(),
        })
      )
  );

const approvedAs = (toolCallId: string) => ({
  toolCallId,
  expectedFingerprint: undefined,
  questionTurn: { turnEventId: "turn-1", trustLevel: "owner" as const },
});

describe("An approved call", () => {
  it("never runs a frozen input whose input function gives blocked", async () => {
    const peek = readWordTool(({ word }) =>
      word === "secret" ? "blocked" : "read"
    );

    const blocked = await Effect.runPromise(
      Effect.flip(
        peek.executeApproved({ word: "secret" }, approvedAs("approval-1"))
      )
    );
    const allowed = await Effect.runPromise(
      peek.executeApproved({ word: "plain" }, approvedAs("approval-2"))
    );

    expect(blocked.message).toBe(blockedCallReason);
    expect(allowed).toEqual({ word: "plain" });
  });
});

describe("The outcome-refusal rules", () => {
  it("read the class of a call in this run from its input, so a read tool that its input raised to blocked refuses silence", async () => {
    const refusal = await silenceRefusalAfter("refusal-raised-owner", {
      inThisRun: failedCall("peek", "secret", deniedOutput),
    });

    expect(refusal).toBe(silenceAfterFailureMessage);
  });

  it("allow silence after a failed read call in this run", async () => {
    const refusal = await silenceRefusalAfter("refusal-read-owner", {
      inThisRun: failedCall("peek", "plain", errorOutput),
    });

    expect(refusal).toBeUndefined();
  });

  it("count a recorded failed call as changing when the class of its tool depends on the input, because the recorded input can differ", async () => {
    const refusal = await silenceRefusalAfter("refusal-recorded-owner", {
      recorded: failedCall("peek", "plain", errorOutput),
    });

    expect(refusal).toBe(silenceAfterFailureMessage);
  });

  it("allow silence after a recorded failed call of a tool that reads for every input", async () => {
    const refusal = await silenceRefusalAfter("refusal-recorded-read-owner", {
      recorded: failedCall("look", "plain", errorOutput),
    });

    expect(refusal).toBeUndefined();
  });
});
