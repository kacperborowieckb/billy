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
} from "../src/approval/tool-gate.ts";
import { agentTool, noReadUrl } from "../src/model-gateway/agent-tool.ts";
import type { ModelStep } from "../src/model-gateway/model-step.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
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
import { takesCall } from "./operation-table.ts";
import { operationTables } from "./operation-tables.ts";

const gatedTool = (tool: CallClassified) => ({
  ...tool,
  ownerValuesNeededOf: (): ReturnType<GatedTool["ownerValuesNeededOf"]> =>
    undefined,
  outsideDestinationsOf: () => [],
  sendsOnlyBoundedValues: () => false,
  isPrivateAddition: () => false,
  changesSeveralRecords: () => false,
  readUrlOf: noReadUrl,
  storesStandingInstruction: storingNoStandingInstruction,
  followUpOf: () => Option.none(),
});

const WideInput = z.object({ wide: z.boolean() });

const isWideInput = (value: unknown): value is z.infer<typeof WideInput> =>
  WideInput.safeParse(value).success;

describe("a call that browses public sites", () => {
  const start = "https://flats.test/list";
  const decisionAfter = (
    reads: Pick<
      GatedCall,
      | "readOutsideText"
      | "sourceConnections"
      | "ownAccountsRead"
      | "mayHoldPrivateText"
    >,
    foundUrls: readonly string[] = [],
    goalIsOwnerWords = true
  ) =>
    gateDecisionOf({
      tool: {
        ...gatedTool(callClassified({ callClass: "Read" })),
        browseRequestOf: () => ({ urlsToFind: [start], goalIsOwnerWords }),
      },
      input: {},
      isFoundUrl: (url) => foundUrls.includes(url),
      approvalMode: "AskOwner",
      ...reads,
    });
  const web = {
    readOutsideText: true,
    sourceConnections: ["page:flats.test", "web-search"],
    ownAccountsRead: [],
    mayHoldPrivateText: false,
  };

  it("runs while the run read no text from outside", () => {
    expect(
      decisionAfter({
        readOutsideText: false,
        sourceConnections: [],
        ownAccountsRead: [],
      })
    ).toEqual({ _tag: "Run" });
  });

  it.each([
    ["public web text", web],
    ["text that names no source", { ...web, sourceConnections: [] }],
  ])("runs after %s only with a Found URL", (_name, reads) => {
    expect(decisionAfter(reads, [start])).toEqual({ _tag: "RunFoundUrl" });
    expect(decisionAfter(reads)).toMatchObject({
      _tag: "Deny",
      code: "url_not_found",
    });
  });

  it("is denied after public web text when the goal is not in the Owner words", () => {
    expect(decisionAfter(web, [start], false)).toMatchObject({
      _tag: "Deny",
      code: "outside_instruction",
    });
  });

  it.each([
    ["text that may be private", { ...web, mayHoldPrivateText: true }],
    [
      "a run that does not say it",
      {
        readOutsideText: true,
        sourceConnections: web.sourceConnections,
        ownAccountsRead: [],
      },
    ],
  ])("is denied after %s, also with a Found URL", (_name, reads) => {
    expect(decisionAfter(reads, [start])).toMatchObject({
      _tag: "Deny",
      code: "other_connection",
    });
  });
});

describe("The tool sets and the call class", () => {
  it("offers forget_preview in the tool sets of the main Conversation, and in no Side Session tool set", async () => {
    const toolSets = await everyToolSet();

    for (const toolSetName of ["ownerMessage", "forwardedMessage"]) {
      expect(Object.keys(toolSets[toolSetName] ?? {}), toolSetName).toContain(
        "forget_preview"
      );
    }
    for (const toolSetName of ["followUp", "scheduledTask"]) {
      expect(
        Object.keys(toolSets[toolSetName] ?? {}),
        toolSetName
      ).not.toContain("forget_preview");
    }
  });

  it("is Read for an op of settings with no value to change, and Undoable otherwise", async () => {
    const { ownerMessage } = await everyToolSet();
    const classOf = (input: Record<string, unknown>) =>
      ownerMessage?.["settings"]?.callClassOf(input);

    expect(classOf({ op: "quiet_hours" })).toBe("Read");
    expect(classOf({ op: "quiet_hours", start: "22:00" })).toBe("Undoable");
    expect(classOf({ op: "message_budget" })).toBe("Read");
    expect(classOf({ op: "mutes", action: "list" })).toBe("Read");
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
        ownAccountsRead: [],
        isFoundUrl: () => false,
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
      | "readOwnOutsideText"
      | "sourceConnections"
      | "ownAccountsRead"
      | "mayHoldPrivateText"
      | "isFoundUrl"
      | "approvalMode"
      | "ownerWords"
      | "runWithoutOwnerWords"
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
          ownAccountsRead: [],
          isFoundUrl: () => false,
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
          ownAccountsRead: [],
          isFoundUrl: () => false,
          approvalMode: "AskOwner",
        })._tag
      ).toBe(decided);
    }
  );
});

const approvalModes = ["AskOwner", "Propose", "Unavailable"] as const;

describe("a call that waits for a tap unless it is in the Owner words", () => {
  const ownWordsAlone = {
    tool: classedTool("Lasting", "UnlessInOwnerWords"),
    input: {},
    readOutsideText: false,
    readOwnOutsideText: false,
    sourceConnections: [],
    ownAccountsRead: [],
    isFoundUrl: () => false,
    approvalMode: "AskOwner",
    ownerWords: "undo that",
  } as const satisfies GatedCall;

  it("runs with no tap in the Owner words, also after carried text from outside", () => {
    for (const readOutsideText of [false, true]) {
      expect(gateDecisionOf({ ...ownWordsAlone, readOutsideText })).toEqual({
        _tag: "RunInOwnerWords",
      });
    }
  });

  it.each<[string, Partial<GatedCall>]>([
    ["text from outside in the Turn", { readOwnOutsideText: true }],
    ["no Owner words", { ownerWords: undefined }],
    ["a run that proposes", { approvalMode: "Propose" }],
    ["a run that cannot ask", { approvalMode: "Unavailable" }],
  ])("waits for the tap with %s", (_name, difference) => {
    expect(gateDecisionOf({ ...ownWordsAlone, ...difference })).toEqual({
      _tag: "AskOwner",
    });
  });

  it("waits for the tap when the run does not say if it read text from outside", () => {
    const { readOwnOutsideText: _, ...unsaid } = ownWordsAlone;
    expect(gateDecisionOf(unsaid)).toEqual({ _tag: "AskOwner" });
  });
});

describe("an undoable change of several records in one call", () => {
  const severalAtOnce: GatedCall = {
    tool: {
      ...gatedTool(callClassified({ callClass: "Undoable" })),
      changesSeveralRecords: () => true,
    },
    input: {},
    readOutsideText: true,
    readOwnOutsideText: true,
    sourceConnections: [],
    ownAccountsRead: [],
    isFoundUrl: () => false,
    approvalMode: "AskOwner",
    ownerWords: "remove all of them",
  };

  it("runs in a run with Owner words", () => {
    expect(gateDecisionOf(severalAtOnce)).toEqual({
      _tag: "RunUndoableChange",
      ownerWords: "remove all of them",
    });
  });

  it.each<[string, Partial<GatedCall>, GateDecision["_tag"]]>([
    [
      "waits in a run with no Owner words",
      { ownerWords: undefined },
      "AskOwner",
    ],
    [
      "waits in a run of a job, a watch, or a Scheduled Task, whatever words it holds",
      { runWithoutOwnerWords: true, approvalMode: "Propose" },
      "AskOwner",
    ],
    [
      "is denied in a run that cannot ask",
      { ownerWords: undefined, approvalMode: "Unavailable" },
      "Deny",
    ],
  ])("%s", (_name, difference, decision) => {
    expect(gateDecisionOf({ ...severalAtOnce, ...difference })._tag).toBe(
      decision
    );
  });
});

type WriteKind =
  | "local_with_inverse"
  | "standing_instruction"
  | "local_with_no_inverse"
  | "needs_owner_words"
  | "lasting_outbound"
  | "undoable_outbound";

const callClassOfKind: Readonly<Record<WriteKind, CallClass>> = {
  local_with_inverse: "Undoable",
  standing_instruction: "Undoable",
  local_with_no_inverse: "Lasting",
  needs_owner_words: "Undoable",
  lasting_outbound: "Lasting",
  undoable_outbound: "Undoable",
};

const writeToolOf = (kind: WriteKind) => ({
  ...gatedTool(callClassified({ callClass: callClassOfKind[kind] })),
  storesStandingInstruction: () =>
    kind === "standing_instruction" ? { texts: [] } : undefined,
  ownerValuesNeededOf: () =>
    kind === "needs_owner_words" ? noDecidingValues() : undefined,
  outsideDestinationsOf: () =>
    kind === "lasting_outbound" || kind === "undoable_outbound"
      ? ["connection-a"]
      : [],
});

const tagsOf = (
  tool: GatedTool,
  ownerWords?: string,
  runWithoutOwnerWords = false
): readonly GateDecision["_tag"][] =>
  approvalModes.map(
    (approvalMode) =>
      gateDecisionOf({
        tool,
        input: {},
        readOutsideText: true,
        sourceConnections: ["connection-a"],
        ownAccountsRead: [],
        isFoundUrl: () => false,
        approvalMode,
        ownerWords,
        runWithoutOwnerWords,
      })._tag
  );

const privateAdditionTool = {
  ...writeToolOf("lasting_outbound"),
  isPrivateAddition: () => true,
};

const privateAdditionTagOf = (
  call: Partial<
    Pick<GatedCall, "approvalMode" | "ownerWords" | "readOutsideText" | "tool">
  >
) =>
  gateDecisionOf({
    tool: privateAdditionTool,
    input: {},
    readOutsideText: false,
    sourceConnections: ["connection-a"],
    ownAccountsRead: [],
    isFoundUrl: () => false,
    approvalMode: "AskOwner",
    ownerWords: "save a draft to Ana that says yes",
    ...call,
  })._tag;

const tagAfterAnotherSource = (tool: GatedTool) =>
  privateAdditionTagOf({
    tool: { ...tool, outsideDestinationsOf: () => ["connection-b"] },
    readOutsideText: true,
  });

describe("The gate for a private addition", () => {
  it("runs in the chat of the Owner, and checks the request after outside text", () => {
    expect(privateAdditionTagOf({})).toBe("RunPrivateAddition");
    expect(privateAdditionTagOf({ readOutsideText: true })).toBe(
      "CheckOwnerAsked"
    );
  });

  it("asks when the run has no words of the Owner, and in a run that Billy starts", () => {
    expect(privateAdditionTagOf({ ownerWords: undefined })).toBe("AskReviewer");
    for (const readOutsideText of [false, true]) {
      expect(
        privateAdditionTagOf({ readOutsideText, approvalMode: "Propose" })
      ).toBe("AskOwner");
      expect(
        privateAdditionTagOf({ readOutsideText, approvalMode: "Unavailable" })
      ).toBe("Deny");
    }
  });

  it("keeps the rule of today for a tool with no declaration", () => {
    const tool = writeToolOf("lasting_outbound");

    for (const readOutsideText of [false, true]) {
      expect(privateAdditionTagOf({ tool, readOutsideText })).toBe(
        "AskReviewer"
      );
    }
  });

  it("checks the request also after text of another source, and asks for a tool with no declaration", () => {
    expect(tagAfterAnotherSource(privateAdditionTool)).toBe("CheckOwnerAsked");
    expect(tagAfterAnotherSource(writeToolOf("lasting_outbound"))).toBe(
      "AskOwner"
    );
  });
});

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
    {
      kind: "needs_owner_words",
      decided: ["AskOwner", "AskOwner", "Deny"],
    },
    { kind: "lasting_outbound", decided: ["AskReviewer", "AskOwner", "Deny"] },
    {
      kind: "undoable_outbound",
      decided: ["RunUndoableChange", "AskOwner", "Deny"],
    },
  ])("decides a $kind write for each approval mode", ({ kind, decided }) => {
    expect(tagsOf(writeToolOf(kind))).toEqual(decided);
  });

  it("runs an undoable_outbound write in a run without Owner words that proposes", () => {
    expect(tagsOf(writeToolOf("undoable_outbound"), undefined, true)).toEqual([
      "RunUndoableChange",
      "RunUndoableChange",
      "Deny",
    ]);
  });

  it("checks the Owner words of a change that needs them", () => {
    for (const readOutsideText of [false, true]) {
      expect(
        gateDecisionOf({
          tool: writeToolOf("needs_owner_words"),
          input: {},
          readOutsideText,
          sourceConnections: [],
          ownAccountsRead: [],
          isFoundUrl: () => false,
          approvalMode: "AskOwner",
          ownerWords: "help me read 20 minutes a day",
        })
      ).toEqual({
        _tag: "CheckOwnerWords",
        ownerWords: "help me read 20 minutes a day",
      });
    }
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
            ownAccountsRead: [],
            isFoundUrl: () => false,
            approvalMode: "AskOwner",
            ownerWords,
          })._tag
        ).toBe(decided);
      }
    }
  );

  it("takes the gate rule of each local change from the declarations of its tool", async () => {
    const { ownerMessage } = await everyToolSet();
    const classOf = (toolName: string, input: unknown) => {
      const tool = ownerMessage?.[toolName];
      if (tool?.ownerTapOf(input) === "BeforeEveryRun") {
        return "tap";
      }
      if (
        tool?.ownerValuesNeededOf(input, { readOutsideText: false }) !==
        undefined
      ) {
        return "needs_owner_words";
      }
      return tool?.storesStandingInstruction(input) === undefined
        ? tool?.callClassOf(input)
        : "standing_instruction";
    };
    const runPrompt = { _tag: "RunPrompt", prompt: "List my tasks" };
    const due = { localDueTime: "2099-01-01T09:00" };

    expect({
      close: classOf(notesToolName, {
        op: "close_loop",
        noteIds: ["a"],
        reason: "done",
      }),
      reminder: classOf("set_schedule", {
        action: { _tag: "SendText", text: "Pay Ana" },
        ...due,
      }),
      mute: classOf("settings", { op: "mutes", action: "mute" }),
      unmute: classOf("settings", { op: "mutes", action: "undo" }),
      quietHours: classOf("settings", {
        op: "quiet_hours",
        start: "22:00",
        end: "07:00",
      }),
      budget: classOf("settings", { op: "message_budget", sends: 2 }),
      preset: classOf("settings", { op: "identity_preset", preset: "witty" }),
      prompt: classOf("set_schedule", { action: runPrompt, ...due }),
      newPrompt: classOf("change_schedule", {
        scheduleId: "a",
        action: runPrompt,
      }),
      newTime: classOf("change_schedule", { scheduleId: "a", ...due }),
      cancel: classOf("cancel_schedule", { scheduleId: "a" }),
      noteEdit: classOf(notesToolName, {
        op: "change",
        noteId: "a",
        text: "b",
      }),
      timeZone: classOf("settings", {
        op: "time_zone",
        timeZone: "Europe/Warsaw",
      }),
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
      linkedCapture: classOf(notesToolName, {
        op: "add",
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
      routine: "needs_owner_words",
      routineLog: "Undoable",
      routinePause: "needs_owner_words",
      routineCorrection: "needs_owner_words",
      routineConfirm: "tap",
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
  offer_form: [{ input: { form: 1 }, reversal: "cannot be undone" }],
  ...Object.fromEntries(
    operationTables.map(({ tool, calls }) => [
      tool,
      calls.flatMap(({ input, reversal }) =>
        reversal === undefined ? [] : [{ input, reversal }]
      ),
    ])
  ),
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
  settings: [
    {
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
      reversal: "RestoreTimeZone",
    },
    {
      input: { op: "quiet_hours", start: "22:00", end: "07:00" },
      reversal: "RestorePreference",
    },
    {
      input: { op: "message_budget", sends: 2 },
      reversal: "RestorePreference",
    },
    {
      input: { op: "identity_preset", preset: "witty" },
      reversal: "RestorePreference",
    },
    {
      input: { op: "detail_level", detailLevel: "brief" },
      reversal: "RestorePreference",
    },
    { input: { op: "mutes", action: "mute" }, reversal: "RestorePreference" },
    { input: { op: "mutes", action: "undo" }, reversal: "RestorePreference" },
    {
      input: { op: "own_work", ownWork: "paused" },
      reversal: "RestorePreference",
    },
  ],
  contact_details: [
    {
      input: { action: "set", name: "phone", value: "555 010 203" },
      reversal: "RestoreContactDetail",
    },
    {
      input: { action: "delete", name: "phone" },
      reversal: "RestoreContactDetail",
    },
  ],
  update_profile: [
    {
      input: { action: "remove", entryId: "a" },
      reversal: "RestoreProfileEntry",
    },
  ],
  learn_style: [{ input: {}, reversal: "RestoreStyleRules" }],
  goal_plan: [
    { input: { op: "start" }, reversal: "RestoreGoalPlan" },
    {
      input: { op: "change", goalPlanId: "a" },
      reversal: "RestoreGoalPlan",
    },
  ],
  planned_jobs: [
    {
      input: {
        op: "plan",
        goalPlanId: "a",
        task: "b",
        help: "research",
        localDueTime: "2026-01-01T09:00",
        reason: "c",
        privateWords: [],
      },
      reversal: "RestorePlannedJob",
    },
    {
      input: { op: "change", goalPlanId: "a" },
      reversal: "RestorePlannedJob",
    },
    { input: { op: "stop", goalPlanId: "a" }, reversal: "RestorePlannedJob" },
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
  stop_background_job: [{ input: {}, reversal: "cannot be undone" }],
  triggers: [{ input: { op: "set_up" }, reversal: "cannot be undone" }],
  stored_scripts: [{ input: { op: "set_up" }, reversal: "cannot be undone" }],
  work_log: [
    {
      input: { op: "correct", entryId: "a", text: "b" },
      reversal: "RestoreWorkLogEntries",
    },
    {
      input: { op: "delete", entryIds: ["a"] },
      reversal: "RestoreWorkLogEntries",
    },
  ],
  ask_for_grant: [
    {
      input: { connection: "a", tool: "b", bounds: {} },
      reversal: "cannot be undone",
    },
  ],
};

const readTools = [
  "find_files",
  "read_file",
  "list_schedules",
  "list_grants",
  "list_changes",
  "start_background_job",
  "list_background_jobs",
  "show_current_screen",
  "send_pictures",
  "message_background_job",
  "read_file_pages",
  "save_job_file",
  "run_browser_task",
  "start_part",
  "finish_part",
  "keep_working",
  "wait_until",
  "finish_job",
  "complete_form_details",
  "routines",
  "run_script",
  "find_mcp_tools",
  "call_mcp_tool",
  "connect_mcp_server",
  "connect_phone",
  "show_devices",
  "stay_silent",
  "react",
  "settings",
  "search_web",
  "read_page",
  "withdraw_proposal",
  "end_onboarding",
  "forget_preview",
  "log_work",
  "read_work_log",
  "billy_pages",
];

const toolsWithNoLocalChange = new Set(
  [...readTools, "make_proposal", "offer_voices"].filter(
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
          if (!takesCall(tool, input)) {
            continue;
          }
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
              tool.isUndoable(input) || toolName === "change_routine",
              call
            ).toBe(true);
          }
        }
      }
    }
  });
});

describe("The gate in a Turn that cannot ask the Owner for Approval", () => {
  it("denies a Lasting call", () => {
    expect(
      gateDecisionOf({
        tool: gatedTool(callClassified({ callClass: "Lasting" })),
        input: {},
        readOutsideText: false,
        sourceConnections: [],
        ownAccountsRead: [],
        isFoundUrl: () => false,
        approvalMode: "Unavailable",
      })
    ).toEqual({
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
  ownAccountsRead: [],
  isFoundUrl: () => false,
  approvalMode,
});

describe("The gate for a call that sends data outside", () => {
  it.each(["Read", "AlwaysAsk"] as const)(
    "asks the Owner for a %s call after outside text with no source to a Connection",
    (callClass) => {
      expect(
        gateDecisionOf(callToB({ callClass, sourceConnections: [] }))
      ).toEqual({
        _tag: "AskOwner",
      });
    }
  );

  it.each(["Propose"] as const)(
    "denies a read call after outside text with no source to a Connection, in the mode %s",
    (approvalMode) => {
      expect(
        gateDecisionOf(
          callToB({ callClass: "Read", sourceConnections: [], approvalMode })
        )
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

const readsBeforeTheCall = {
  "the calendar in an owner run": {
    sourceConnections: ["calendar"],
    ownAccountsRead: ["calendar"],
  },
  "the calendar with Bounded values": {
    sourceConnections: [],
    ownAccountsRead: ["calendar"],
  },
  "a web search": {
    sourceConnections: ["web-search"],
    ownAccountsRead: [],
  },
  "a web search and then the calendar": {
    sourceConnections: ["calendar", "web-search"],
    ownAccountsRead: ["calendar"],
  },
  "a web search and then the calendar with Bounded values": {
    sourceConnections: ["web-search"],
    ownAccountsRead: ["calendar"],
  },
  "a page and then the calendar": {
    sourceConnections: ["calendar", "page:a.example"],
    ownAccountsRead: ["calendar"],
  },
  "a row of an earlier Turn that read the calendar and the web": {
    sourceConnections: ["calendar", "web-search"],
    ownAccountsRead: [],
  },
  "only a forwarded message": { sourceConnections: [], ownAccountsRead: [] },
} as const;

const nextCalls = {
  "a free text read of the calendar": ["Read", "calendar"],
  "a free text read of Notion": ["Read", "notion"],
  "a Web Search": ["Read", "web-search"],
  "an undoable write to Notion": ["Undoable", "notion"],
  "a lasting write to Notion": ["Lasting", "notion"],
} as const;

type NextCall = keyof typeof nextCalls;

type DecidedInEachMode = readonly [
  AskOwner: GateDecision["_tag"],
  Propose: GateDecision["_tag"],
  Unavailable: GateDecision["_tag"],
];

const runs = ["Run", "Run", "Run"] as const;
const runsAsOwnAccountRead = [
  "RunOwnAccountRead",
  "RunOwnAccountRead",
  "RunOwnAccountRead",
] as const;
const asksOrIsDenied = ["AskOwner", "Deny", "Deny"] as const;
const asksOrIsAProposal = ["AskOwner", "AskOwner", "Deny"] as const;

const writesToNotionAsk = {
  "an undoable write to Notion": asksOrIsAProposal,
  "a lasting write to Notion": asksOrIsAProposal,
} as const;

const decidedAfter: Readonly<
  Record<
    keyof typeof readsBeforeTheCall,
    Readonly<Record<NextCall, DecidedInEachMode>>
  >
> = {
  "the calendar in an owner run": {
    "a free text read of the calendar": runs,
    "a free text read of Notion": runsAsOwnAccountRead,
    "a Web Search": asksOrIsDenied,
    ...writesToNotionAsk,
  },
  "the calendar with Bounded values": {
    "a free text read of the calendar": asksOrIsDenied,
    "a free text read of Notion": runsAsOwnAccountRead,
    "a Web Search": asksOrIsDenied,
    ...writesToNotionAsk,
  },
  "a web search": {
    "a free text read of the calendar": runsAsOwnAccountRead,
    "a free text read of Notion": runsAsOwnAccountRead,
    "a Web Search": runs,
    ...writesToNotionAsk,
  },
  "a web search and then the calendar": {
    "a free text read of the calendar": runs,
    "a free text read of Notion": runsAsOwnAccountRead,
    "a Web Search": asksOrIsDenied,
    ...writesToNotionAsk,
  },
  "a web search and then the calendar with Bounded values": {
    "a free text read of the calendar": runsAsOwnAccountRead,
    "a free text read of Notion": runsAsOwnAccountRead,
    "a Web Search": asksOrIsDenied,
    ...writesToNotionAsk,
  },
  "a page and then the calendar": {
    "a free text read of the calendar": runs,
    "a free text read of Notion": runsAsOwnAccountRead,
    "a Web Search": asksOrIsDenied,
    ...writesToNotionAsk,
  },
  "a row of an earlier Turn that read the calendar and the web": {
    "a free text read of the calendar": runs,
    "a free text read of Notion": runsAsOwnAccountRead,
    "a Web Search": runs,
    ...writesToNotionAsk,
  },
  "only a forwarded message": {
    "a free text read of the calendar": asksOrIsDenied,
    "a free text read of Notion": asksOrIsDenied,
    "a Web Search": asksOrIsDenied,
    ...writesToNotionAsk,
  },
};

const namesOf = <Name extends string>(named: Readonly<Record<Name, unknown>>) =>
  Object.keys(named).filter((name): name is Name => Object.hasOwn(named, name));

describe("The gate for the next call after a read of outside text", () => {
  it.each(
    namesOf(readsBeforeTheCall).flatMap((read) =>
      namesOf(nextCalls).map((next) => ({ read, next }))
    )
  )("decides $next after $read, in each approval mode", ({ read, next }) => {
    const [callClass, destination] = nextCalls[next];
    const decided = (["AskOwner", "Propose", "Unavailable"] as const).map(
      (approvalMode) =>
        gateDecisionOf({
          tool: {
            ...gatedTool(callClassified({ callClass })),
            outsideDestinationsOf: () => [destination],
          },
          input: {},
          readOutsideText: true,
          ...readsBeforeTheCall[read],
          isFoundUrl: () => false,
          approvalMode,
        })._tag
    );

    expect(decided).toEqual(decidedAfter[read][next]);
  });
});

const deniedAsBlocked = {
  _tag: "Deny",
  reason: blockedCallReason,
  code: "blocked_tool",
} as const;

describe("The gate for an outside write when the Owner is not present", () => {
  it.each(["Undoable", "Lasting"] as const)(
    "asks the Owner for a %s call of a Turn that proposes and has no run fact of a run without Owner words, to a source and to another destination",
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

  it("asks the Owner for a Lasting call of a run without Owner words that proposes", () => {
    for (const readOutsideText of [false, true]) {
      for (const sourceConnections of [[], ["connection-b"]]) {
        expect(
          gateDecisionOf({
            ...callToB({
              callClass: "Lasting",
              readOutsideText,
              sourceConnections,
              approvalMode: "Propose",
            }),
            runWithoutOwnerWords: true,
          })
        ).toEqual({ _tag: "AskOwner" });
      }
    }
  });

  it.each([
    {
      readOutsideText: false,
      sourceConnections: [],
      decided: "RunUndoableChange",
    },
    {
      readOutsideText: true,
      sourceConnections: ["connection-b"],
      decided: "RunUndoableChange",
    },
    { readOutsideText: true, sourceConnections: [], decided: "AskOwner" },
  ] as const)(
    "runs an Undoable call of a run without Owner words that proposes unless the source rule asks (outside text $readOutsideText, sources $sourceConnections)",
    ({ readOutsideText, sourceConnections, decided }) => {
      expect(
        gateDecisionOf({
          ...callToB({
            callClass: "Undoable",
            readOutsideText,
            sourceConnections,
            approvalMode: "Propose",
          }),
          runWithoutOwnerWords: true,
        })._tag
      ).toBe(decided);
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

describe("The gate after the review of a Lasting card", () => {
  it("never runs the call: it asks the Owner after ask, and denies it after refuse", () => {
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
          outsideChanges: {
            outsideCalls: new Set(),
            readOutsideText: false,
          },
          runWithoutOwnerWords: false,
        })
      )
  );

const approvedAs = (toolCallId: string) => ({
  toolCallId,
  expectedFingerprint: undefined,
  questionTurn: { turnEventId: "turn-1", trustLevel: "owner" as const },
  recordIds: [],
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
