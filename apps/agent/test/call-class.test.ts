import { Effect, Predicate } from "effect";
import { describe, expect, it } from "vitest";

import type { CallClass } from "../src/approval/call-class.ts";
import { callClassified } from "../src/approval/call-class.ts";
import { tracedValueSourcesOf } from "../src/approval/deciding-values.ts";
import { gateDecisionOf } from "../src/approval/tool-gate.ts";
import type { ApprovalMode, GatedTool } from "../src/approval/tool-gate.ts";
import { callMcpToolTool } from "../src/mcp/call-mcp-tool-tool.ts";
import { mcpCatalogEntryOf } from "../src/mcp/mcp-catalog.ts";
import type { McpCatalogTool } from "../src/mcp/mcp-catalog.ts";
import type { FingerprintedMcpToolCopy } from "../src/mcp/mcp-tool-fingerprint.ts";
import type { McpToolServices } from "../src/mcp/mcp-tool-services.ts";
import { reviewedMcpProfiles } from "../src/mcp/profiles/reviewed-profiles.ts";
import type { AgentTool } from "../src/model-gateway/agent-tool.ts";
import { routineOps } from "../src/routine/change-routine-input.ts";
import { everyToolSet } from "./every-tool-set.ts";
import { takesCall } from "./operation-table.ts";
import { operationTables } from "./operation-tables.ts";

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
  ...Object.fromEntries(
    operationTables.map(({ tool, calls }) => [tool, calls])
  ),
  find_files: [row("Read", {})],
  read_file: [row("Read", { fileId: "a" })],
  list_schedules: [row("Read")],
  list_grants: [row("Read")],
  list_changes: [row("Read")],
  ask_for_grant: [row("AlwaysAsk", { connection: "a", tool: "b", bounds: {} })],
  start_background_job: [row("Read")],
  list_background_jobs: [row("Read")],
  show_current_screen: [row("Read")],
  send_pictures: [row("Read")],
  message_background_job: [row("Read")],
  stop_background_job: [row("Lasting")],
  read_file_pages: [row("Read")],
  save_job_file: [row("Read")],
  run_browser_task: [row("Read")],
  start_part: [
    row("Read", { brief: "a", waitsForTap: false }),
    row("AlwaysAsk", { brief: "a", waitsForTap: true }),
  ],
  finish_part: [row("Read")],
  keep_working: [row("Read")],
  wait_until: [row("Read")],
  finish_job: [row("Read")],
  offer_form: [row("AlwaysAsk", { form: 1 })],
  complete_form_details: [row("Read", { form: 1 })],
  routines: [row("Read")],
  run_script: [row("Read", { sources: { trackerIds: ["a"] }, script: "b" })],
  triggers: [row("Read", { op: "list" }), row("AlwaysAsk", { op: "set_up" })],
  stored_scripts: [
    row("Read", { op: "list" }),
    row("AlwaysAsk", { op: "set_up" }),
  ],
  find_mcp_tools: [row("Read", { query: "a" })],
  call_mcp_tool: [row("Read", { connection: "a", tool: "b" })],
  connect_mcp_server: [row("AlwaysAsk", { connection: "a" })],
  connect_phone: [row("Read")],
  show_devices: [row("Read")],
  stay_silent: [row("Read")],
  react: [row("Read", { emoji: "👍" })],
  search_web: [row("Read", { query: "a" })],
  read_page: [row("Read", { url: "https://a.example/menu" })],
  withdraw_proposal: [row("Read", { proposalId: "a" })],
  end_onboarding: [row("Read")],
  forget_preview: [row("AlwaysAsk")],
  make_proposal: [row("AlwaysAsk")],
  offer_voices: [row("AlwaysAsk")],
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
  update_profile: [row("Undoable", { action: "remove", entryId: "a" })],
  contact_details: [
    row("Read", { action: "read" }),
    row("Undoable", { action: "set", name: "phone", value: "555 010 203" }),
    row("Undoable", { action: "delete", name: "phone" }),
  ],
  learn_style: [row("Undoable")],
  settings: [
    row("Undoable", { op: "time_zone", timeZone: "Europe/Warsaw" }),
    row("Read", { op: "quiet_hours" }),
    row("Undoable", { op: "quiet_hours", start: "22:00", end: "07:00" }),
    row("Read", { op: "message_budget" }),
    row("Undoable", { op: "message_budget", sends: 2 }),
    row("Undoable", { op: "identity_preset", preset: "witty" }),
    row("Undoable", { op: "detail_level", detailLevel: "brief" }),
    row("Undoable", { op: "mutes", action: "mute" }),
    row("Undoable", { op: "mutes", action: "undo" }),
    row("Read", { op: "mutes", action: "list" }),
    row("Read", { op: "own_work" }),
    row("Undoable", { op: "own_work", ownWork: "paused" }),
    row("Undoable", { op: "own_work", ownWork: "on" }),
    row("Read", { op: "brief" }),
    row("Undoable", { op: "brief", brief: "off" }),
    row("Undoable", { op: "brief", extraBriefAt: "now" }),
  ],
  goal_plan: [
    row("Read", { op: "list" }),
    row("Undoable", { op: "start" }),
    row("Undoable", { op: "change", goalPlanId: "a" }),
    row("Undoable", { op: "pause", goalPlanId: "a" }),
    row("Undoable", { op: "continue", goalPlanId: "a" }),
    row("Undoable", { op: "end", goalPlanId: "a" }),
  ],
  planned_jobs: [
    row("Read", { op: "list" }),
    row("Undoable", {
      op: "plan",
      goalPlanId: "a",
      task: "b",
      help: "research",
      localDueTime: "2026-01-01T09:00",
      reason: "c",
      privateWords: [],
    }),
    row("Undoable", { op: "change", goalPlanId: "a" }),
    row("Undoable", { op: "stop", goalPlanId: "a" }),
  ],
  change_routine: routineOps.map((op) => row("Undoable", { op, values: {} })),
  disconnect_mcp_connection: [row("AlwaysAsk", { connection: "a" })],
  undo_receipt_item: [row("Lasting", { itemId: "u1" })],
  work_log: [
    row("Read", { op: "list" }),
    row("Undoable", { op: "correct", entryId: "a", text: "b" }),
    row("Undoable", { op: "delete", entryIds: ["a"] }),
  ],
  billy_pages: [
    row("Read", { op: "make" }),
    row("Read", { op: "send", pageId: "a" }),
    row("Read", { op: "copy", pageId: "a", form: "pdf" }),
    row("Undoable", { op: "change", pageId: "a", request: "b", name: "c" }),
    row("Undoable", { op: "delete", pageId: "a" }),
  ],
  read_work_log: [row("Read", {})],
  log_work: [row("Read", { entries: [{ kind: "done", text: "a" }] })],
};

const reviewedEntries = reviewedMcpProfiles.map((profile) =>
  mcpCatalogEntryOf(profile)
);

const annotationsOf = ({ drafted }: McpCatalogTool) => {
  const annotated = drafted?.annotationKind;
  if (annotated === "read") {
    return { readOnlyHint: true };
  }
  return annotated === "write" ? { destructiveHint: false } : {};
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
  serviceRow("Lasting", serviceInput("gmail", "create_draft")),
  serviceRow("Lasting", serviceInput("gmail", "update_draft")),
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

const asksTheOwner = (tool: GatedTool, input: unknown) => {
  const destinations = tool.outsideDestinationsOf(input);
  const modes =
    destinations.length === 0 ? approvalModes : approvalModes.slice(0, 1);
  return [false, true].some((readOutsideText) =>
    modes.some(
      (approvalMode) =>
        gateDecisionOf({
          tool,
          input,
          readOutsideText,
          sourceConnections: destinations,
          ownAccountsRead: [],
          isFoundUrl: () => false,
          approvalMode,
        })._tag === "AskOwner"
    )
  );
};

const localCallsThatAsked = [
  "ask_for_grant",
  "change_routine change",
  "change_routine coaching",
  "change_routine confirm",
  "change_routine correct",
  "change_routine delete_entry",
  "change_routine hold",
  "change_routine pause",
  "change_routine resume",
  "change_routine set_up",
  "disconnect_mcp_connection",
  "goal_plan change",
  "goal_plan continue",
  "goal_plan end",
  "goal_plan pause",
  "goal_plan start",
  "make_proposal",
  "notes close_loop",
  "offer_form",
  "offer_voices",
  "planned_jobs plan",
  "read_page",
  "settings own_work",
  "start_part",
  "stored_scripts set_up",
  "triggers set_up",
  "undo_receipt_item",
];

const serviceToolsThatAsked = new Set([
  "gmail forward",
  "gmail reply",
  "gmail send_message",
  "gmail trash_message",
  "gmail trash_thread",
  "google_calendar delete_event",
  "google_calendar respond_to_event",
  ...[
    "ai-search",
    "calendar-cancel-events",
    "calendar-create-events",
    "calendar-update-events",
    "connector-search",
    "create-comment",
    "create-suggested-edit",
    "delete-comment",
    "delete-databases",
    "delete-pages",
    "move-pages",
    "resolve-suggested-edit",
    "restore-version",
    "send-message-to-session",
    "set-comment-reaction",
    "spawn-session",
    "stop-session",
    "update-comment",
    "update-data-source",
    "update-enabled-skills",
    "update-folder",
    "update-page",
    "update-sidebar-tabs",
    "update-skill-settings",
    "upload-skill",
  ].map((name) => `notion notion-${name}`),
]);

const serviceArgumentsThatAsked = new Set(
  [
    serviceInput("google_calendar", "create_event", guest),
    serviceInput("google_calendar", "create_event", { visibility: "public" }),
    serviceInput("google_calendar", "update_event", { visibility: "public" }),
  ].map((input) => JSON.stringify(input))
);

const askedBefore = (input: ReturnType<typeof serviceInput>) =>
  serviceToolsThatAsked.has(`${input.connection} ${input.tool}`) ||
  serviceArgumentsThatAsked.has(JSON.stringify(input));

const rowsOfNarrowJobTools: Readonly<Record<string, readonly Row[]>> = {
  change_routine: [row("Undoable", { op: "log", values: {} })],
  triggers: [row("AlwaysAsk", { op: "set_up" })],
  billy_pages: [
    row("Read", { op: "make" }),
    row("Read", { op: "update", data: {} }),
    row("Undoable", { op: "change", pageId: "a", request: "b", name: "c" }),
  ],
};

const jobToolSetNames: ReadonlySet<string> = new Set([
  "job",
  "ownJob",
  "goalResearch",
  "goalFormErrand",
  "goalDraft",
]);

const localRowsOf = (
  toolName: string,
  toolSetName: string,
  tool: AgentTool
): readonly Row[] =>
  (
    (jobToolSetNames.has(toolSetName)
      ? rowsOfNarrowJobTools[toolName]
      : undefined) ??
    localTable[toolName] ??
    []
  ).filter(({ input }) => takesCall(tool, input));

const operationsOf = (tool: AgentTool): readonly AgentTool[] =>
  tool.joined === undefined ? [tool] : Object.values(tool.joined.operations);

const opOf = (input: unknown) =>
  Predicate.hasProperty(input, "op") ? ` ${String(input.op)}` : "";

describe("The call class", () => {
  it("is in the table for every tool of every tool set", async () => {
    const toolSets = await everyToolSet();

    for (const [toolSetName, tools] of Object.entries(toolSets)) {
      for (const [toolName, tool] of Object.entries(tools)) {
        const rows = localRowsOf(toolName, toolSetName, tool);
        const where = `${toolName} in ${toolSetName}`;
        expect(rows, where).not.toEqual([]);
        for (const { input, callClass } of rows) {
          expect(tool.callClassOf(input), where).toBe(callClass);
        }
      }
    }
  });

  it.each(serviceTable)("is $callClass for $name", ({ input, callClass }) => {
    expect(serviceTool.callClassOf(input)).toBe(callClass);
  });

  it("comes with deciding values for every tool that is not Read", async () => {
    const toolSets = await everyToolSet();
    const withoutDecidingValues = Object.values({
      ...toolSets,
      services: { call_mcp_tool: serviceTool },
    }).flatMap((tools) =>
      Object.entries(tools).flatMap(([name, tool]) =>
        operationsOf(tool).some(
          (operation) =>
            (operation.callClass !== "Read" || !operation.readsForEveryInput) &&
            operation.decidingValuesOf === undefined
        )
          ? [name]
          : []
      )
    );

    expect(withoutDecidingValues).toEqual([]);
  });

  it("never reads an address of a service call as the Owner words", async () => {
    const input = serviceInput("google_calendar", "create_event", guest);
    const decidingArguments = await Effect.runPromise(
      serviceTool.decidingValuesOf?.(input) ?? Effect.succeed([])
    );

    expect(
      tracedValueSourcesOf(decidingArguments, "invite ana@example.com")
    ).toEqual([
      {
        argument: "arguments.attendeeEmails",
        role: "Recipient",
        source: "Outside",
      },
    ]);
  });

  it("never reads an id of a service call as the Owner words", async () => {
    const input = serviceInput("google_calendar", "create_event", {
      calendarId: "primary",
    });
    const decidingArguments = await Effect.runPromise(
      serviceTool.decidingValuesOf?.(input) ?? Effect.succeed([])
    );

    expect(
      tracedValueSourcesOf(decidingArguments, "put it in my primary calendar")
    ).toEqual([
      { argument: "arguments.calendarId", role: "Target", source: "Outside" },
    ]);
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
      changed.callClassOf(serviceInput("google_calendar", "create_event"))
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

    expect(tool.callClassOf(serviceInput("google_calendar", "new_write"))).toBe(
      "Lasting"
    );
  });

  it("asks the Owner for a marked service tool with a dotted name", () => {
    const entry = mcpCatalogEntryOf({
      catalogId: "dotted_server",
      displayName: "Dotted server",
      description: "A server with dotted tool names.",
      serverUrl: "https://mcp.test.example/mcp",
      tools: [{ name: "admin.tools.list", send: { _tag: "Always" } }],
    });
    const copy = {
      ...copyOf({ name: "admin.tools.list" }),
      annotations: { readOnlyHint: true },
    };
    const tool = callMcpToolTool(
      {
        ...reviewedServices,
        catalog: [entry],
        states: new Map([[entry.catalogId, "ready"]]),
        copies: new Map([[entry.catalogId, [copy]]]),
      },
      "event-1"
    );
    const input = serviceInput(entry.catalogId, copy.name);

    expect(tool.callClassOf(input)).toBe("Lasting");
    expect(asksTheOwner(tool, input)).toBe(true);
  });

  it("is Blocked for a blocked call", () => {
    expect(
      callClassified({
        callClass: "Blocked",
        ownerTap: "InTheRun",
      }).callClassOf({})
    ).toBe("Blocked");
  });

  it("still asks the Owner for each local call that asked before", async () => {
    const toolSets = await everyToolSet();
    const asking = new Set<string>();

    for (const [toolSetName, tools] of Object.entries(toolSets)) {
      for (const [toolName, tool] of Object.entries(tools)) {
        for (const { input } of localRowsOf(toolName, toolSetName, tool)) {
          if (asksTheOwner(tool, input)) {
            asking.add(`${toolName}${opOf(input)}`);
          }
        }
      }
    }

    expect([...asking].toSorted()).toEqual(localCallsThatAsked);
  });

  it("still asks the Owner for each service call that asked before", () => {
    expect(
      everyServiceCall.filter((input) => asksTheOwner(serviceTool, input))
    ).toEqual(everyServiceCall.filter(askedBefore));
  });
});
