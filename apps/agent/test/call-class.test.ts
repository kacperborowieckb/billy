import { describe, expect, it } from "vitest";

import { callClassOf } from "../src/approval/call-class-of.ts";
import type { CallClass } from "../src/approval/call-class.ts";
import { riskClassified } from "../src/approval/risk-class.ts";
import { gateDecisionOf } from "../src/approval/tool-gate.ts";
import type { ApprovalMode, GatedTool } from "../src/approval/tool-gate.ts";
import { callMcpToolTool } from "../src/mcp/call-mcp-tool-tool.ts";
import { mcpCatalogEntryOf } from "../src/mcp/mcp-catalog.ts";
import type { McpCatalogTool } from "../src/mcp/mcp-catalog.ts";
import type { FingerprintedMcpToolCopy } from "../src/mcp/mcp-tool-fingerprint.ts";
import type { McpToolServices } from "../src/mcp/mcp-tool-services.ts";
import { reviewedMcpProfiles } from "../src/mcp/profiles/reviewed-profiles.ts";
import { routineOps } from "../src/routine/change-routine-input.ts";
import { everyToolSet } from "./every-tool-set.ts";

interface Row {
  readonly input: unknown;
  readonly callClass: CallClass;
}

const row = (callClass: CallClass, input: unknown = {}): Row => ({
  input,
  callClass,
});

const dueTime = { localDueTime: "2099-01-01T09:00" };

const runPrompt = { _tag: "RunPrompt", prompt: "a" };

const localTable: Readonly<Record<string, readonly Row[]>> = {
  search_notes: [row("Read", { query: "a" })],
  list_linked_notes: [row("Read", { noteId: "a" })],
  list_open_loops: [row("Read")],
  list_schedules: [row("Read")],
  routines: [row("Read")],
  find_mcp_tools: [row("Read", { query: "a" })],
  call_mcp_tool: [row("Read", { connection: "a", tool: "b" })],
  connect_mcp_server: [row("AlwaysAsk", { connection: "a" })],
  connect_phone: [row("Read")],
  show_devices: [row("Read")],
  stay_silent: [row("Read")],
  react: [row("Read", { emoji: "👍" })],
  search_web: [row("Read", { query: "a" })],
  withdraw_proposal: [row("Read", { proposalId: "a" })],
  end_onboarding_topic: [row("Read")],
  forget_preview: [row("AlwaysAsk")],
  make_proposal: [row("AlwaysAsk")],
  capture_note: [
    row("Undoable", { text: "a" }),
    row("Undoable", { text: "a", linkedNoteIds: ["b"] }),
  ],
  update_note: [row("Undoable", { noteId: "a", text: "b" })],
  close_open_loop: [row("Undoable", { noteId: "a", reason: "done" })],
  set_schedule: [
    row("Undoable", { action: { _tag: "SendText", text: "a" }, ...dueTime }),
    row("Undoable", { action: runPrompt, ...dueTime }),
  ],
  change_schedule: [
    row("Undoable", { scheduleId: "a", ...dueTime }),
    row("Undoable", { scheduleId: "a", action: runPrompt }),
  ],
  cancel_schedule: [row("Undoable", { scheduleId: "a" })],
  snooze_check_in: [row("Undoable")],
  answer_check_in: [row("Undoable")],
  set_time_zone: [row("Undoable", { timeZone: "Europe/Warsaw" })],
  update_profile: [row("Undoable", { action: "remove", entryId: "a" })],
  learn_style: [row("Undoable")],
  mute_proactive_message: [
    row("Undoable", { action: "mute" }),
    row("Undoable", { action: "undo" }),
    row("Undoable", { action: "list" }),
  ],
  quiet_hours: [row("Read"), row("Undoable", { start: "22:00", end: "07:00" })],
  proactive_message_budget: [row("Read"), row("Undoable", { sends: 2 })],
  set_identity_preset: [row("Undoable", { preset: "cheeky" })],
  change_routine: routineOps.map((op) => row("Undoable", { op, values: {} })),
  disconnect_mcp_connection: [row("AlwaysAsk", { connection: "a" })],
  undo_receipt_item: [row("Lasting", { itemId: "u1" })],
};

const reviewedEntries = reviewedMcpProfiles.map((profile) =>
  mcpCatalogEntryOf(profile)
);

const annotationsOf = ({ drafted }: McpCatalogTool) => {
  const annotated = drafted?.annotationRiskClass;
  if (annotated === "read") {
    return { readOnlyHint: true };
  }
  return annotated === "change" ? { destructiveHint: false } : {};
};

const copyOf = (tool: McpCatalogTool): FingerprintedMcpToolCopy => ({
  name: tool.name,
  description: tool.name,
  fingerprint: tool.fingerprint ?? "unpinned",
  annotations: annotationsOf(tool),
  inputSchema: { type: "object" },
});

const reviewedServices = {
  catalog: reviewedEntries,
  states: new Map(
    reviewedEntries.map((entry) => [entry.catalogId, "ready"] as const)
  ),
  copies: new Map(
    reviewedEntries.map((entry) => [entry.catalogId, entry.tools.map(copyOf)])
  ),
  readIds: new Map(),
} as unknown as McpToolServices;

const serviceTool = callMcpToolTool(reviewedServices, "event-1");

const serviceInput = (
  connection: string,
  tool: string,
  args: Readonly<Record<string, unknown>> = {}
) => ({ connection, tool, arguments: args });

const guest = { attendeeEmails: ["ana@example.com"] };

const serviceRow = (
  callClass: CallClass,
  input: ReturnType<typeof serviceInput>
) => ({
  name: `${input.connection} ${input.tool} ${JSON.stringify(input.arguments)}`,
  input,
  callClass,
});

const serviceTable = [
  serviceRow("Read", serviceInput("google_calendar", "get_event")),
  serviceRow("Undoable", serviceInput("google_calendar", "create_event")),
  serviceRow("Lasting", serviceInput("google_calendar", "create_event", guest)),
  serviceRow(
    "AlwaysAsk",
    serviceInput("google_calendar", "create_event", {
      visibility: "public",
    })
  ),
  serviceRow("Lasting", serviceInput("google_calendar", "update_event")),
  serviceRow("Lasting", serviceInput("google_calendar", "respond_to_event")),
  serviceRow("Lasting", serviceInput("google_calendar", "delete_event")),
  serviceRow("Read", serviceInput("notion", "notion-search")),
  serviceRow("Lasting", serviceInput("notion", "notion-create-pages")),
  serviceRow("Lasting", serviceInput("notion", "notion-delete-pages")),
  serviceRow("Lasting", serviceInput("notion", "notion-create-comment")),
  serviceRow("AlwaysAsk", serviceInput("notion", "notion-move-pages")),
  serviceRow(
    "AlwaysAsk",
    serviceInput("notion", "notion-update-skill-settings")
  ),
];

const everyServiceCall = reviewedEntries.flatMap((entry) =>
  entry.tools.flatMap((tool) =>
    [{}, guest, { visibility: "public" }].map((args) =>
      serviceInput(entry.catalogId, tool.name, args)
    )
  )
);

const approvalModes: readonly ApprovalMode[] = [
  "AskOwner",
  "Propose",
  "Unavailable",
];

const asksToday = (tool: GatedTool, input: unknown) => {
  const destinations = tool.outsideDestinationsOf(input);
  const modes =
    destinations.length === 0 ? approvalModes : approvalModes.slice(0, 1);
  return (["owner", "untrusted"] as const).some((trustLevel) =>
    modes.some(
      (approvalMode) =>
        gateDecisionOf({
          tool,
          input,
          trustLevel,
          sourceConnections: destinations,
          approvalMode,
        })._tag === "AskOwner"
    )
  );
};

const runsOnItsClass: ReadonlySet<CallClass> = new Set(["Read", "Undoable"]);

const wouldRunACallThatAsksToday = (tool: GatedTool, input: unknown) =>
  asksToday(tool, input) &&
  runsOnItsClass.has(callClassOf(tool, input)) &&
  tool.changesRoutine?.(input) !== true;

describe("The call class", () => {
  it("is in the table for every tool of every tool set", async () => {
    const toolSets = await everyToolSet();

    for (const [toolSetName, tools] of Object.entries(toolSets)) {
      for (const [toolName, tool] of Object.entries(tools)) {
        const rows = localTable[toolName] ?? [];
        const where = `${toolName} in ${toolSetName}`;
        expect(rows, where).not.toEqual([]);
        for (const { input, callClass } of rows) {
          expect(callClassOf(tool, input), where).toBe(callClass);
        }
      }
    }
  });

  it.each(serviceTable)("is $callClass for $name", ({ input, callClass }) => {
    expect(callClassOf(serviceTool, input)).toBe(callClass);
  });

  it("is Lasting for a write with an inverse whose definition is not pinned", () => {
    const changed = callMcpToolTool(
      {
        ...reviewedServices,
        copies: new Map(
          reviewedEntries.map((entry) => [
            entry.catalogId,
            entry.tools.map((tool) => ({
              ...copyOf(tool),
              fingerprint: "changed",
            })),
          ])
        ),
      },
      "event-1"
    );

    expect(
      callClassOf(changed, serviceInput("google_calendar", "create_event"))
    ).toBe("Lasting");
  });

  it("is Lasting for a write of a service tool that the profile does not list", () => {
    const unlisted = {
      ...copyOf({ name: "new_write" }),
      annotations: { destructiveHint: false },
    };
    const tool = callMcpToolTool(
      {
        ...reviewedServices,
        copies: new Map([["google_calendar", [unlisted]]]),
      },
      "event-1"
    );

    expect(
      callClassOf(tool, serviceInput("google_calendar", "new_write"))
    ).toBe("Lasting");
  });

  it("is Blocked for a blocked call", () => {
    expect(
      callClassOf(
        { ...serviceTool, ...riskClassified("blocked"), alwaysAsks: true },
        {}
      )
    ).toBe("Blocked");
  });

  it("never lets a local call that asks today run, except a Routine change, which keeps its own rule", async () => {
    const toolSets = await everyToolSet();

    for (const tools of Object.values(toolSets)) {
      for (const [toolName, tool] of Object.entries(tools)) {
        for (const { input } of localTable[toolName] ?? []) {
          expect(wouldRunACallThatAsksToday(tool, input), toolName).toBe(false);
        }
      }
    }
  });

  it("never lets a service call that asks today run", () => {
    expect(
      everyServiceCall.filter((input) =>
        wouldRunACallThatAsksToday(serviceTool, input)
      )
    ).toEqual([]);
    expect(
      everyServiceCall.filter((input) => asksToday(serviceTool, input)).length
    ).toBeGreaterThan(0);
  });
});
