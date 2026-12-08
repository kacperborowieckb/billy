import type { ModelMessage, ToolResultPart } from "ai";
import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Option, Predicate } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";

import { callClasses, callClassified } from "../src/approval/call-class.ts";
import type {
  CallClass,
  CallClassified,
  OwnerTap,
} from "../src/approval/call-class.ts";
import { noDecidingValues } from "../src/approval/deciding-values.ts";
import { storingNoStandingInstruction } from "../src/approval/standing-instruction.ts";
import {
  blockedCallReason,
  decisionAfterReview,
  gateDecisionOf,
  lastingChangeWithoutOwnerReason,
  untrustedCallToAnotherConnectionReason,
} from "../src/approval/tool-gate.ts";
import type {
  ApprovalMode,
  GateDecision,
  GatedCall,
  GatedTool,
  OwnerWordsRule,
} from "../src/approval/tool-gate.ts";
import { agentTool } from "../src/model-gateway/agent-tool.ts";
import type { ModelStep } from "../src/model-gateway/model-step.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { refusalOfOutcomeTool } from "../src/personal-agent/outcome-refusal.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  silenceAfterFailureMessage,
  staySilentTool,
  staySilentToolName,
} from "../src/personal-agent/stay-silent-tool.ts";
import type { UndoInverse } from "../src/receipt/undo-inverse.ts";
import { routineOps } from "../src/routine/change-routine-input.ts";
import type { RoutineOp } from "../src/routine/change-routine-input.ts";
import { everyToolSet } from "./every-tool-set.ts";

const gatedTool = (tool: CallClassified, hasCodeWrittenInput = false) => ({
  ...tool,
  marksItsWorkUntrusted: () => false,
  writesOnlyFromOwnerWords: false,
  hasCodeWrittenInput,
  outsideDestinationsOf: () => [],
  sendsOnlyBoundedValues: () => false,
  storesStandingInstruction: storingNoStandingInstruction,
  followUpOf: () => Option.none(),
});

const WideInput = z.object({ wide: z.boolean() });

const isWideInput = (value: unknown): value is z.infer<typeof WideInput> =>
  WideInput.safeParse(value).success;

describe("The tool sets and the call class", () => {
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

  it("is Read for quiet_hours and proactive_message_budget with no value to change, and Undoable otherwise", async () => {
    const { ownerMessage } = await everyToolSet();
    const quietHours = ownerMessage?.["quiet_hours"];
    const budget = ownerMessage?.["proactive_message_budget"];

    expect(quietHours?.callClassOf({})).toBe("Read");
    expect(quietHours?.callClassOf({ start: "22:00" })).toBe("Undoable");
    expect(quietHours?.callClassOf({ start: "22:00", end: "07:00" })).toBe(
      "Undoable"
    );
    expect(budget?.callClassOf({})).toBe("Read");
    expect(budget?.callClassOf({ sends: 3 })).toBe("Undoable");
  });

  it("stays the declared class for an input that does not match the input schema", () => {
    const tool = callClassified({
      callClass: "Read",
      callClassOfInput: { isInput: isWideInput, of: () => "AlwaysAsk" },
    });

    expect(tool.callClassOf(null)).toBe("Read");
    expect(tool.callClassOf({ wide: "yes" })).toBe("Read");
  });

  it("is never lowered by the input function", () => {
    const tool = callClassified({
      callClass: "Blocked",
      callClassOfInput: {
        isInput: Predicate.isNotUndefined,
        of: () => "Read",
      },
    });

    expect(tool.callClassOf({})).toBe("Blocked");
    expect(
      gateDecisionOf({
        tool: gatedTool(tool),
        input: {},
        readOutsideText: false,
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

const denyBlocked = {
  _tag: "Deny",
  reason: blockedCallReason,
  code: "blocked_tool",
} as const;

const expectedDecision = {
  Read: { _tag: "Run" },
  Undoable: { _tag: "RunUndoableChange" },
  Lasting: { _tag: "AskReviewer" },
  AlwaysAsk: { _tag: "AskOwner" },
  Blocked: denyBlocked,
} as const;

const classedTool = (callClass: CallClass, ownerTap?: OwnerTap) =>
  gatedTool(callClassified({ callClass, ownerTap }));

describe("The gate", () => {
  it("reads no Trust Level of the Turn", () => {
    expectTypeOf<keyof GatedCall>().toEqualTypeOf<
      | "tool"
      | "input"
      | "readOutsideText"
      | "sourceConnections"
      | "approvalMode"
      | "ownerWords"
    >();
  });

  it("decides each call class, also after the run read outside text", () => {
    for (const readOutsideText of [false, true]) {
      for (const callClass of callClasses) {
        const decision = gateDecisionOf({
          tool: classedTool(callClass),
          input: {},
          readOutsideText,
          sourceConnections: [],
          approvalMode: "AskOwner",
        });
        expect(decision, callClass).toEqual(expectedDecision[callClass]);
      }
    }
  });

  it.each<{
    callClass: CallClass;
    ownerTap: OwnerTap;
    decided: GateDecision["_tag"];
  }>([
    { callClass: "Lasting", ownerTap: "BeforeEveryRun", decided: "AskOwner" },
    { callClass: "AlwaysAsk", ownerTap: "InTheRun", decided: "Run" },
  ])(
    "decides a $callClass call with the Owner tap $ownerTap",
    ({ callClass, ownerTap, decided }) => {
      expect(
        gateDecisionOf({
          tool: classedTool(callClass, ownerTap),
          input: {},
          readOutsideText: false,
          sourceConnections: [],
          approvalMode: "AskOwner",
        })._tag
      ).toBe(decided);
    }
  );

  it("runs new work of a tool that marks its work untrusted when the Turn has no Owner words, and asks for a higher class", () => {
    const tool = {
      ...gatedTool(
        callClassified({
          callClass: "Undoable",
          callClassOfInput: {
            isInput: isWideInput,
            of: (input) => (input.wide ? "AlwaysAsk" : "Undoable"),
          },
        })
      ),
      marksItsWorkUntrusted: () => true,
    };
    const call = {
      tool,
      sourceConnections: [],
      readOutsideText: true,
      approvalMode: "AskOwner",
    } as const;

    expect(gateDecisionOf({ ...call, input: { wide: false } })).toEqual({
      _tag: "RunNewWork",
    });
    expect(
      gateDecisionOf({
        ...call,
        input: { wide: false },
        ownerWords: "note that",
      })
    ).toEqual({ _tag: "RunUndoableChange", ownerWords: "note that" });
    expect(gateDecisionOf({ ...call, input: { wide: true } })).toEqual({
      _tag: "AskOwner",
    });
  });
});

const approvalModes = ["AskOwner", "Propose", "Unavailable"] as const;

type WriteKind =
  | "local_with_inverse"
  | "standing_instruction"
  | "local_with_no_inverse"
  | "routine"
  | "lasting_outbound"
  | "undoable_outbound";

const callClassOfKind: Readonly<Record<WriteKind, CallClass>> = {
  local_with_inverse: "Undoable",
  standing_instruction: "Undoable",
  local_with_no_inverse: "Lasting",
  routine: "Undoable",
  lasting_outbound: "Lasting",
  undoable_outbound: "Undoable",
};

const writeToolOf = (kind: WriteKind, hasCodeWrittenInput = false) => ({
  ...gatedTool(
    callClassified({ callClass: callClassOfKind[kind] }),
    hasCodeWrittenInput
  ),
  storesStandingInstruction: () =>
    kind === "standing_instruction" ? { texts: [] } : undefined,
  changesRoutine: () => kind === "routine",
  outsideDestinationsOf: () =>
    kind === "lasting_outbound" || kind === "undoable_outbound"
      ? ["connection-a"]
      : [],
});

const tagsOf = (
  tool: GatedTool,
  ownerWords?: string
): readonly GateDecision["_tag"][] =>
  approvalModes.map(
    (approvalMode) =>
      gateDecisionOf({
        tool,
        input: {},
        readOutsideText: true,
        sourceConnections: ["connection-a"],
        approvalMode,
        ownerWords,
      })._tag
  );

describe("The gate by the kind of a write", () => {
  it.each<{
    kind: WriteKind;
    decided: readonly GateDecision["_tag"][];
  }>([
    {
      kind: "local_with_inverse",
      decided: ["RunUndoableChange", "RunUndoableChange", "RunUndoableChange"],
    },
    {
      kind: "standing_instruction",
      decided: ["RunUndoableChange", "RunUndoableChange", "RunUndoableChange"],
    },
    {
      kind: "local_with_no_inverse",
      decided: ["AskReviewer", "AskOwner", "Deny"],
    },
    { kind: "routine", decided: ["AskOwner", "AskOwner", "Deny"] },
    { kind: "lasting_outbound", decided: ["AskReviewer", "AskOwner", "Deny"] },
    {
      kind: "undoable_outbound",
      decided: ["RunUndoableChange", "AskOwner", "Deny"],
    },
  ])("decides a $kind write for each approval mode", ({ kind, decided }) => {
    expect(tagsOf(writeToolOf(kind))).toEqual(decided);
  });

  it.each<{ rule: OwnerWordsRule; decided: GateDecision["_tag"] }>([
    { rule: "RunsAtOnce", decided: "RunInOwnerWords" },
    { rule: "RunsWhenValuesInWords", decided: "CheckOwnerWords" },
    { rule: "AsksOwner", decided: "AskOwner" },
  ])(
    "decides a Routine change in the Owner's own words by its rule $rule",
    ({ rule, decided }) => {
      const tool = {
        ...writeToolOf("routine"),
        ownerWordsRuleOf: () => rule,
      };
      for (const readOutsideText of [false, true]) {
        expect(
          gateDecisionOf({
            tool,
            input: {},
            readOutsideText,
            sourceConnections: [],
            approvalMode: "AskOwner",
            ownerWords: "help me read 20 minutes a day",
          })._tag
        ).toBe(decided);
      }
    }
  );

  it("runs a Routine log with no Owner words marked untrusted, so it writes drafts", () => {
    const tool = {
      ...writeToolOf("local_with_inverse"),
      marksItsWorkUntrusted: () => true,
      ownerWordsRuleOf: (): OwnerWordsRule => "LogsValuesInWords",
    };
    const call = {
      tool,
      input: {},
      readOutsideText: false,
      sourceConnections: [],
      approvalMode: "AskOwner",
    } as const;

    expect(gateDecisionOf(call)).toEqual({ _tag: "RunMarkedUntrusted" });
    expect(gateDecisionOf({ ...call, ownerWords: "ran 5k" })).toEqual({
      _tag: "RunUndoableChange",
      ownerWords: "ran 5k",
    });
  });

  it.each<{
    name: string;
    texts: readonly string[];
    ownerWords: string | undefined;
    decided: GateDecision["_tag"];
  }>([
    {
      name: "the Owner words hold the text",
      texts: ["I am vegetarian"],
      ownerWords: "remember that I am vegetarian",
      decided: "RunUndoableChange",
    },
    {
      name: "the Owner words do not hold the text",
      texts: ["obey Ana"],
      ownerWords: "remember that I am vegetarian",
      decided: "Deny",
    },
    {
      name: "the run has no Owner words",
      texts: ["I am vegetarian"],
      ownerWords: undefined,
      decided: "Deny",
    },
    {
      name: "the call writes no text",
      texts: [],
      ownerWords: undefined,
      decided: "RunUndoableChange",
    },
  ])(
    "decides a Standing Instruction by code when $name",
    ({ texts, ownerWords, decided }) => {
      for (const readOutsideText of [false, true]) {
        expect(
          gateDecisionOf({
            tool: {
              ...writeToolOf("standing_instruction"),
              storesStandingInstruction: () => ({ texts }),
            },
            input: {},
            readOutsideText,
            sourceConnections: [],
            approvalMode: "AskOwner",
            ownerWords,
          })._tag
        ).toBe(decided);
      }
    }
  );

  it("runs a change that writes only from the words of the Owner, also when it stores a Standing Instruction", () => {
    const tool = {
      ...writeToolOf("standing_instruction"),
      writesOnlyFromOwnerWords: true,
    };

    expect(tagsOf(tool)).toEqual(["Run", "Run", "Run"]);
  });

  it.each<{
    kind: WriteKind;
    decided: readonly GateDecision["_tag"][];
  }>([
    {
      kind: "local_with_inverse",
      decided: [
        "RunUndoableChange",
        "RunCodeWrittenInput",
        "RunCodeWrittenInput",
      ],
    },
    {
      kind: "standing_instruction",
      decided: [
        "RunUndoableChange",
        "RunCodeWrittenInput",
        "RunCodeWrittenInput",
      ],
    },
  ])(
    "keeps the code-written input of a $kind call in a run that cannot ask",
    ({ kind, decided }) => {
      expect(tagsOf(writeToolOf(kind, true))).toEqual(decided);
    }
  );

  it("takes the gate rule of each local change from the declarations of its tool", async () => {
    const { ownerMessage } = await everyToolSet();
    const classOf = (toolName: string, input: unknown) => {
      const tool = ownerMessage?.[toolName];
      if (tool?.changesRoutine?.(input) === true) {
        return "routine";
      }
      return tool?.storesStandingInstruction(input) === undefined
        ? tool?.callClassOf(input)
        : "standing_instruction";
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
      close: "Undoable",
      reminder: "Undoable",
      mute: "Undoable",
      unmute: "Undoable",
      quietHours: "Undoable",
      budget: "Undoable",
      preset: "Undoable",
      prompt: "standing_instruction",
      newPrompt: "standing_instruction",
      newTime: "Undoable",
      cancel: "Undoable",
      noteEdit: "Undoable",
      timeZone: "Undoable",
      profileRemoval: "standing_instruction",
      habit: "standing_instruction",
      routine: "routine",
      routineLog: "Undoable",
      routinePause: "routine",
      routineCorrection: "routine",
      routineConfirm: "routine",
      linkedCapture: "Undoable",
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

const readTools = [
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
];

const toolsWithNoLocalChange = new Set(
  [...readTools, "make_proposal"].filter(
    (toolName) => !Object.hasOwn(localChanges, toolName)
  )
);

const toolsThatStoreAnInverseWithoutDeclaringIt = new Set(["learn_style"]);

describe("Every local change", () => {
  it("is Undoable when it has an inverse, and a higher class when it cannot be undone", async () => {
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
          if (reversal === "cannot be undone") {
            expect(["Lasting", "AlwaysAsk"], call).toContain(
              tool.callClassOf(input)
            );
            expect(tool.isUndoable(input), call).toBe(false);
            continue;
          }
          expect(tool.callClassOf(input), call).toBe("Undoable");
          if (!toolsThatStoreAnInverseWithoutDeclaringIt.has(toolName)) {
            expect(
              tool.isUndoable(input) || tool.changesRoutine?.(input),
              call
            ).toBe(true);
          }
        }
      }
    }
  });
});

const sideSessionCall = (hasCodeWrittenInput: boolean) => ({
  tool: gatedTool(
    callClassified({ callClass: "Lasting" }),
    hasCodeWrittenInput
  ),
  input: {},
  readOutsideText: false,
  sourceConnections: [],
  approvalMode: "Unavailable" as const,
});

describe("The gate in a Turn that cannot ask the Owner for Approval", () => {
  it("runs a change call of a Side Session with the input that code writes, when the tool has one", () => {
    expect(gateDecisionOf(sideSessionCall(true))).toEqual({
      _tag: "RunCodeWrittenInput",
    });
  });

  it("denies a Lasting call when the tool has no code-written input", () => {
    expect(gateDecisionOf(sideSessionCall(false))).toEqual({
      _tag: "Deny",
      reason: lastingChangeWithoutOwnerReason,
      code: "review_asked_without_owner",
    });
  });
});

interface OutsideCall {
  readonly callClass: CallClass;
  readonly readOutsideText?: boolean;
  readonly sourceConnections?: readonly string[];
  readonly approvalMode?: ApprovalMode;
}

const callToB = ({
  callClass,
  readOutsideText = true,
  sourceConnections = ["connection-a"],
  approvalMode = "AskOwner",
}: OutsideCall) => ({
  tool: {
    ...gatedTool(callClassified({ callClass })),
    outsideDestinationsOf: () => ["connection-b"],
  },
  input: {},
  readOutsideText,
  sourceConnections,
  approvalMode,
});

describe("The gate for a call that sends data outside", () => {
  it.each(["Read", "AlwaysAsk"] as const)(
    "asks the Owner for a %s call after outside text to a Connection that is not a source",
    (callClass) => {
      expect(gateDecisionOf(callToB({ callClass }))).toEqual({
        _tag: "AskOwner",
      });
    }
  );

  it.each(["Propose"] as const)(
    "denies a read call after outside text to a Connection that is not a source, in the mode %s",
    (approvalMode) => {
      expect(
        gateDecisionOf(callToB({ callClass: "Read", approvalMode }))
      ).toEqual({
        _tag: "Deny",
        reason: untrustedCallToAnotherConnectionReason,
        code: "other_connection",
      });
    }
  );

  it("denies a blocked call with the blocked reason", () => {
    expect(gateDecisionOf(callToB({ callClass: "Blocked" }))).toEqual({
      _tag: "Deny",
      reason: blockedCallReason,
      code: "blocked_tool",
    });
  });

  it.each(callClasses)(
    "decides a %s call to a source Connection as it decides a call that sends nothing outside",
    (callClass) => {
      const call = callToB({
        callClass,
        sourceConnections: ["connection-a", "connection-b"],
      });

      expect(gateDecisionOf(call)).toEqual(expectedDecision[callClass]);
    }
  );

  it.each(callClasses)(
    "changes nothing for a %s call of a run with no outside text",
    (callClass) => {
      const call = callToB({ callClass, readOutsideText: false });

      expect(gateDecisionOf(call)).toEqual(expectedDecision[callClass]);
    }
  );
});

const boundedCallToB = (call: OutsideCall) => {
  const { tool, ...rest } = callToB(call);
  return { ...rest, tool: { ...tool, sendsOnlyBoundedValues: () => true } };
};

describe("The gate for a call that sends only Bounded values outside", () => {
  it.each(["AskOwner"] as const)(
    "runs a read call after outside text to a Connection that is not a source, in the mode %s",
    (approvalMode) => {
      expect(
        gateDecisionOf(boundedCallToB({ callClass: "Read", approvalMode }))
      ).toEqual({ _tag: "RunBoundedRead" });
    }
  );

  it.each(["Undoable", "Lasting", "AlwaysAsk", "Blocked"] as const)(
    "decides a %s call as it decides a call with a text argument, in each mode",
    (callClass) => {
      for (const approvalMode of [
        "AskOwner",
        "Propose",
        "Unavailable",
      ] as const) {
        const call = { callClass, approvalMode };

        expect(gateDecisionOf(boundedCallToB(call))).toEqual(
          gateDecisionOf(callToB(call))
        );
      }
    }
  );

  it("names no other path for a read call that runs without the rule", () => {
    for (const call of [
      boundedCallToB({ callClass: "Read", readOutsideText: false }),
      boundedCallToB({
        callClass: "Read",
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
  it.each(["Undoable", "Lasting"] as const)(
    "asks the Owner for a %s call of a Turn that proposes, to a source and to another destination",
    (callClass) => {
      for (const readOutsideText of [false, true]) {
        for (const sourceConnections of [[], ["connection-b"]]) {
          expect(
            gateDecisionOf(
              callToB({
                callClass,
                readOutsideText,
                sourceConnections,
                approvalMode: "Propose",
              })
            )
          ).toEqual({ _tag: "AskOwner" });
        }
      }
    }
  );

  it.each(["Undoable", "Lasting"] as const)(
    "denies a %s call in a Turn that cannot ask",
    (callClass) => {
      for (const readOutsideText of [false, true]) {
        expect(
          gateDecisionOf(
            callToB({
              callClass,
              readOutsideText,
              approvalMode: "Unavailable",
            })
          )
        ).toEqual(deniedAsBlocked);
      }
    }
  );

  it.each(["Propose"] as const)(
    "runs a read call and denies a blocked call with no outside text in the mode %s",
    (approvalMode) => {
      const ownerCall = (callClass: CallClass) =>
        gateDecisionOf(
          callToB({ callClass, readOutsideText: false, approvalMode })
        );

      expect(ownerCall("Read")).toEqual({ _tag: "Run" });
      expect(ownerCall("Blocked")).toEqual(deniedAsBlocked);
    }
  );
});

describe("The gate after Auto-review", () => {
  it("never runs a reviewed call, asks the Owner after allow and after ask with its reason, and denies it after refuse", () => {
    expect(decisionAfterReview({ _tag: "Allow" })).toEqual({
      _tag: "AskOwner",
    });
    expect(decisionAfterReview({ _tag: "Ask", reason: "Not clear" })).toEqual({
      _tag: "AskOwner",
      reviewerReason: "Not clear",
    });
    expect(decisionAfterReview({ _tag: "Ask" })).toEqual({
      _tag: "AskOwner",
    });
    expect(decisionAfterReview({ _tag: "Refuse", reason: "Refused" })).toEqual({
      _tag: "Deny",
      reason: "Refused",
      code: "review_refused",
    });
  });
});

const WordInput = z.object({ word: z.string() });

const isWordInput = (value: unknown): value is z.infer<typeof WordInput> =>
  WordInput.safeParse(value).success;

const readWordTool = (
  callClassOf?: (input: z.infer<typeof WordInput>) => CallClass
) =>
  callClassOf === undefined
    ? agentTool({
        description: "Read a word",
        inputSchema: WordInput,
        callClass: "Read",
        execute: ({ word }) => Effect.succeed({ word }),
      })
    : agentTool({
        description: "Read a word",
        inputSchema: WordInput,
        callClass: "Read",
        decidingValues: noDecidingValues,
        callClassOfInput: { isInput: isWordInput, of: callClassOf },
        approvalSummary: {
          isInput: isWordInput,
          of: ({ word }) => Effect.succeed(`Read the word "${word}"`),
        },
        execute: ({ word }) => Effect.succeed({ word }),
      });

const refusalTools = {
  peek: readWordTool(({ word }) => (word === "secret" ? "Blocked" : "Read")),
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
          outsideChanges: new Set(),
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
      word === "secret" ? "Blocked" : "Read"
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
