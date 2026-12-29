import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  browseAfterPrivateTextReason,
  browseGoalNotOwnerWordsReason,
  browseUrlNotFoundReason,
} from "../src/approval/browse-request.ts";
import {
  noSummaryRefusal,
  proposalLimitRefusal,
} from "../src/approval/draft-approval.ts";
import {
  blockedCallReason,
  changeWithoutOwnerWordsReason,
  fileTextChangeReason,
  lastingChangeWithoutOwnerReason,
  operatorSecretChangeReason,
  outsideStandingInstructionReason,
  ownerTurnOnlyReason,
  reviewStoppedReason,
  standingInstructionWithoutTapReason,
  unaskedChangeLimitReason,
  untrustedCallToAnotherConnectionReason,
  urlNotFoundWithoutOwnerReason,
} from "../src/approval/tool-gate.ts";
import { refusedByReviewReason } from "../src/auto-review/turn-review.ts";
import { loadToolsToolName } from "../src/deferred-tools/load-tools-names.ts";
import {
  ListNewestTracesResponseSchema,
  TraceSkeletonSchema,
} from "../src/edge/operator-contract.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../src/mcp/mcp-tool-names.ts";
import { toolNotInTurnReason } from "../src/model-gateway/call-runner.ts";
import { undecidedCallReason } from "../src/model-gateway/remote-caller-guard.ts";
import { unexpectedToolFailureMessage } from "../src/model-gateway/tool-failed.ts";
import {
  noOpenLoopMessage,
  openLoopNotClosedMessage,
} from "../src/notes/close-open-loop-tool.ts";
import {
  unknownEditedNoteMessage,
  unknownNotesMessage,
} from "../src/notes/note-tool-failure-message.ts";
import { markUntrustedContent } from "../src/notes/note.ts";
import { notesToolName, notesWith } from "../src/notes/notes-tool-names.ts";
import {
  invalidOpenLoopDueTimeMessage,
  noTimeZoneForOpenLoopMessage,
} from "../src/notes/open-loop-input.ts";
import {
  linkedAndUnlinkedMessage,
  noteNotUpdatedMessage,
  nothingToUpdateMessage,
} from "../src/notes/update-note-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  ActiveAgentScheduleLimitReached,
  refuseAtAgentScheduleLimit,
} from "../src/schedule/active-agent-schedule-limit-reached.ts";
import {
  checkInScheduleMessage,
  coachScheduleMessage,
} from "../src/schedule/active-schedule.ts";
import {
  ActiveScheduledTaskLimitReached,
  refuseAtScheduledTaskLimit,
} from "../src/schedule/active-scheduled-task-limit-reached.ts";
import { scheduleNotCancelledMessage } from "../src/schedule/cancel-schedule-tool.ts";
import {
  invalidNewDueTimeMessage,
  newDueAndRepeatGivenMessage,
  newDueTimeInThePastMessage,
  noTimeZoneForChangeMessage,
  nothingToChangeMessage,
  scheduleNotChangedMessage,
} from "../src/schedule/change-schedule-tool.ts";
import { notOpenLoopsMessage } from "../src/schedule/not-open-loops.ts";
import { noActiveScheduleMessage } from "../src/schedule/schedule-presentation.ts";
import {
  dueAndRepeatGivenMessage,
  dueTimeInThePastMessage,
  followUpNeedsOpenLoopsMessage,
  invalidLocalDueTimeMessage,
  mutedOpenLoopsMessage,
  noDueGivenMessage,
  noTimeZoneForScheduleMessage,
  scheduleChangedSinceSetMessage,
  scheduleNotSetMessage,
} from "../src/schedule/set-schedule-tool.ts";
import { traceFailureCodeOf } from "../src/tracing/trace-failure-code.ts";
import { traceSkeletonOf } from "../src/tracing/trace-skeleton.ts";
import type { StoredTurnTrace } from "../src/tracing/turn-trace.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { fakeTool, resetFakes, scriptModel } from "./fakes.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";
import { seedUntrustedHistory } from "./untrusted-history.ts";

const ownerText = "my private words about the garden";
const serviceText = "the service repeats the secret plan";
const argumentValue = "a value only the model wrote";
const privateName = "my.private-diagnosis";
const privateNumber = 8_675_309;

const traceRequest = (
  query: string,
  token: string | null = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request(`https://agent.test/operator/traces?${query}`, {
      headers: token === null ? {} : { Authorization: `Bearer ${token}` },
    })
  );

const traceSequencesOf = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        TurnTraces.pipe(
          Effect.flatMap((traces) => traces.read),
          Effect.map((stored) => stored.map(({ sequence }) => sequence))
        )
      )
  );

const turnWithToolCalls = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  fakeTool.failWith = `The note "${ownerText}" was not kept. ${markUntrustedContent(serviceText)}`;
  scriptModel([
    {
      callTools: [
        { tool: fakeTool.name, input: { word: ownerText } },
        {
          tool: callMcpToolToolName,
          input: {
            connection: testMcpCatalogId,
            tool: "search",
            arguments: { query: argumentValue, [privateName]: privateNumber },
          },
        },
        {
          tool: callMcpToolToolName,
          input: { connection: privateName, tool: privateName, arguments: {} },
        },
      ],
    },
    { say: `I could not keep ${ownerText}.` },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: ownerText })
  );
  const sequence = await vi.waitFor(async () => {
    const [first] = await traceSequencesOf(ownerId);
    expect(first).toBeDefined();
    return first ?? 0;
  });
  return { ownerId, sequence };
};

beforeEach(() => {
  resetFakes();
  fakeTool.callClass = "Undoable";
});

describe("the failure code of a Trace skeleton", () => {
  it("gives a fixed code for a text that code writes, and other for any other text", () => {
    expect(
      traceFailureCodeOf(
        `There is no MCP Connection with the id "${ownerText}". The known ids are: notion.`
      )
    ).toBe("no_such_connection");
    expect(traceFailureCodeOf(markUntrustedContent(serviceText))).toBe(
      "service_error"
    );
    expect(traceFailureCodeOf(markUntrustedContent("is not connected"))).toBe(
      "service_error"
    );
    expect(
      traceFailureCodeOf(
        "More tools match. Code gives the input schemas of the best 5 matches and an index of the others."
      )
    ).toBe("too_many_matches");
    expect(traceFailureCodeOf(`Rejected \`${ownerText}\` «${ownerText}»`)).toBe(
      "other"
    );
  });
});

const modelValue = "an-id-the-model-wrote";
const openLoopMessages = {
  callText: notesWith("add"),
  consequence: "Nothing was changed.",
};

describe("the failure code of a refused change", () => {
  it.each([
    ["change_limit", unaskedChangeLimitReason],
    ["review_refused", refusedByReviewReason("It timed out.")],
    ["review_stopped", reviewStoppedReason],
    ["operator_secret", operatorSecretChangeReason],
    ["owner_turn_only", ownerTurnOnlyReason],
    ["review_asked_without_owner", changeWithoutOwnerWordsReason],
    ["review_asked_without_owner", lastingChangeWithoutOwnerReason],
    ["review_asked_without_owner", fileTextChangeReason],
    ["other_connection", untrustedCallToAnotherConnectionReason],
    ["other_connection", browseAfterPrivateTextReason],
    ["url_not_found", urlNotFoundWithoutOwnerReason],
    ["url_not_found", browseUrlNotFoundReason],
    ["outside_instruction", outsideStandingInstructionReason],
    ["outside_instruction", standingInstructionWithoutTapReason],
    ["outside_instruction", browseGoalNotOwnerWordsReason],
    ["blocked", blockedCallReason],
    ["too_many_offers", proposalLimitRefusal(3)],
    ["no_summary_for_approval", noSummaryRefusal],
    ["tool_not_in_turn", toolNotInTurnReason],
    ["not_allowed", undecidedCallReason],
    ["time_in_past", dueTimeInThePastMessage],
    ["time_in_past", newDueTimeInThePastMessage],
    ["invalid_due_time", invalidLocalDueTimeMessage],
    ["invalid_due_time", invalidNewDueTimeMessage],
    ["invalid_due_time", invalidOpenLoopDueTimeMessage(openLoopMessages)],
    ["no_time_zone", noTimeZoneForScheduleMessage],
    ["no_time_zone", noTimeZoneForChangeMessage],
    ["no_time_zone", noTimeZoneForOpenLoopMessage(openLoopMessages)],
    ["no_due_time", noDueGivenMessage],
    ["due_and_repeat_given", dueAndRepeatGivenMessage],
    ["due_and_repeat_given", newDueAndRepeatGivenMessage],
    ["nothing_to_change", nothingToChangeMessage],
    ["nothing_to_change", nothingToUpdateMessage],
    ["linked_and_unlinked", linkedAndUnlinkedMessage([modelValue])],
    ["not_found", unknownNotesMessage([modelValue], "Nothing was closed.")],
    ["not_found", unknownEditedNoteMessage(modelValue)],
    ["not_found", noActiveScheduleMessage(modelValue)],
    ["no_open_loop", noOpenLoopMessage(modelValue)],
    ["no_open_loop", notOpenLoopsMessage([modelValue])],
    ["muted_open_loop", mutedOpenLoopsMessage([modelValue])],
    ["follow_up_needs_open_loops", followUpNeedsOpenLoopsMessage],
    ["state_changed", scheduleChangedSinceSetMessage],
    ["code_owned_schedule", checkInScheduleMessage],
    ["code_owned_schedule", coachScheduleMessage],
    ["internal_error", scheduleNotSetMessage],
    ["internal_error", scheduleNotChangedMessage],
    ["internal_error", scheduleNotCancelledMessage],
    ["internal_error", openLoopNotClosedMessage],
    ["internal_error", noteNotUpdatedMessage],
    ["internal_error", unexpectedToolFailureMessage],
  ])("is %s for the text of that refusal", (code, refusal) => {
    expect(traceFailureCodeOf(refusal)).toBe(code);
  });

  it("tells the two Schedule limits apart", async () => {
    const refusals = await Effect.runPromise(
      Effect.all([
        refuseAtScheduledTaskLimit(
          Effect.fail(new ActiveScheduledTaskLimitReached({ limit: 3 }))
        ).pipe(Effect.flip),
        refuseAtAgentScheduleLimit(
          Effect.fail(new ActiveAgentScheduleLimitReached({ limit: 3 }))
        ).pipe(Effect.flip),
      ])
    );

    expect(refusals.map(({ message }) => traceFailureCodeOf(message))).toEqual([
      "scheduled_task_limit",
      "follow_up_limit",
    ]);
  });
});

const storedTraceWithCalls = (
  calls: readonly { readonly name: string; readonly input: unknown }[]
) =>
  ({
    sequence: 7,
    ownerId: OwnerIdSchema.make("owner"),
    recordedAt: "2026-11-29T16:00:00.000Z",
    trace: {
      eventId: "event",
      result: "model_failed",
      task: "reply",
      modelId: "model",
      modelSettings: { attempts: 1, attemptTimeoutMillis: 1 },
      request: { kind: "copy", system: "", messages: [] },
      steps: [
        {
          toolCalls: calls.map(({ name, input }, index) => ({
            callId: `call-${index}`,
            name,
            input: JSON.stringify(input),
            output: JSON.stringify({ status: "done" }),
            failed: false,
          })),
          usage: {
            inputTokens: null,
            outputTokens: null,
            cachedInputTokens: null,
            costUsd: null,
          },
        },
      ],
      reply: null,
      error: null,
      usage: {
        inputTokens: null,
        outputTokens: null,
        cachedInputTokens: null,
        costUsd: null,
      },
      modelLatencyMillis: 0,
      outcome: null,
      refusedOutcomeTools: [],
    },
  }) as unknown as StoredTurnTrace;

describe("the names of a Trace skeleton", () => {
  it("shows only reviewed names: a server tool or argument that the profile does not have is unknown", () => {
    const skeleton = traceSkeletonOf(
      storedTraceWithCalls([
        {
          name: callMcpToolToolName,
          input: {
            connection: "google_calendar",
            tool: "list_events",
            arguments: { timeMin: "x", [privateName]: 1 },
          },
        },
        {
          name: callMcpToolToolName,
          input: { connection: "google_calendar", tool: privateName },
        },
      ]),
      {
        offeredToolNames: new Set([callMcpToolToolName]),
        deferredToolNames: new Set(),
        inputFieldsOf: () => new Set(),
        connectionOf: (catalogId) =>
          catalogId === "google_calendar"
            ? {
                toolNames: new Set(["list_events"]),
                argumentNamesOf: () => new Set(["timeMin"]),
              }
            : undefined,
        failureKind: "step_limit",
        mcpCalls: [],
      }
    );

    expect(skeleton).toMatchObject({
      failureKind: "step_limit",
      steps: [
        {
          toolCalls: [
            {
              tool: "list_events",
              argumentNames: ["timeMin", "unknown"],
              status: "done",
            },
            { tool: "unknown", argumentNames: [] },
          ],
        },
      ],
    });
    expect(JSON.stringify(skeleton)).not.toContain(privateName);
  });
});

describe("a load of Deferred tools", () => {
  it("shows each tool with how it was found and the words with no match, never a requested word", () => {
    const stored = storedTraceWithCalls([
      { name: loadToolsToolName, input: { names: [privateName] } },
      { name: notesToolName, input: { op: "change" } },
    ]);
    const { steps } = stored.trace as unknown as {
      steps: { toolCalls: { output: string }[] }[];
    };
    const [load] = steps[0]?.toolCalls ?? [];
    if (load !== undefined) {
      load.output = JSON.stringify({
        loaded: [
          { tool: notesToolName, by: "keyword" },
          { tool: privateName, by: "name" },
        ],
        noMatchCount: 2,
        groups: ["Notes"],
      });
    }

    const skeleton = traceSkeletonOf(stored, {
      offeredToolNames: new Set([loadToolsToolName, notesToolName]),
      deferredToolNames: new Set([notesToolName]),
      inputFieldsOf: () => new Set(),
      connectionOf: () => {},
      failureKind: undefined,
      mcpCalls: [],
    });

    expect(skeleton).toMatchObject({
      steps: [
        {
          toolCalls: [
            {
              name: loadToolsToolName,
              loadedTools: [
                { tool: notesToolName, by: "keyword" },
                { tool: "unknown", by: "name" },
              ],
              noMatchCount: 2,
            },
            { name: "notes (op change)", deferred: true },
          ],
        },
      ],
    });
    expect(JSON.stringify(skeleton)).not.toContain(privateName);
  });
});

describe("a Job Turn Trace with no offered tools", () => {
  it("shows only its kind and result, as before the Trace kept them", () => {
    const stored = storedTraceWithCalls([
      { name: findMcpToolsToolName, input: {} },
    ]);

    const skeleton = traceSkeletonOf(
      { ...stored, trace: { ...stored.trace, task: "job_turn" } } as never,
      {
        offeredToolNames: new Set(),
        deferredToolNames: new Set(),
        inputFieldsOf: () => new Set(),
        connectionOf: () => {},
        failureKind: undefined,
        mcpCalls: [],
      }
    );

    expect(skeleton).toEqual({
      sequence: 7,
      recordedAt: "2026-11-29T16:00:00.000Z",
      eventId: "event",
      task: "job_turn",
      result: "model_failed",
    });
  });
});

describe("an input that does not decode", () => {
  it("names the field and the problem, never the value", () => {
    const output =
      'AI_InvalidToolInputError: Invalid input for tool find_mcp_tools: AI_TypeValidationError: Type validation failed: Value: {"query":"my private words"}.\nError message: Error: SchemaError(Missing key\n  at ["connection"])';
    const stored = storedTraceWithCalls([
      { name: findMcpToolsToolName, input: { query: "my private words" } },
    ]);
    const { steps } = stored.trace as unknown as {
      steps: { toolCalls: { output: string; failed: boolean }[] }[];
    };
    const [call] = steps[0]?.toolCalls ?? [];
    if (call !== undefined) {
      call.output = output;
      call.failed = true;
    }

    const skeleton = traceSkeletonOf(stored, {
      offeredToolNames: new Set([findMcpToolsToolName]),
      deferredToolNames: new Set(),
      inputFieldsOf: () => new Set(["connection", "query"]),
      connectionOf: () => {},
      failureKind: undefined,
      mcpCalls: [],
    });

    expect(skeleton).toMatchObject({
      steps: [
        {
          toolCalls: [
            {
              name: findMcpToolsToolName,
              failure: "invalid_tool_input",
              invalidFields: [{ field: "connection", problem: "missing" }],
            },
          ],
        },
      ],
    });
    expect(JSON.stringify(skeleton)).not.toContain("my private words");
  });

  it("calls a field with a missing key inside it invalid, not missing", () => {
    const stored = storedTraceWithCalls([
      { name: callMcpToolToolName, input: { arguments: {} } },
    ]);
    const [call] =
      (
        stored.trace as unknown as {
          steps: { toolCalls: { output: string; failed: boolean }[] }[];
        }
      ).steps[0]?.toolCalls ?? [];
    if (call !== undefined) {
      call.output =
        'AI_InvalidToolInputError: Invalid input for tool call_mcp_tool: SchemaError(Missing key\n  at ["arguments"]["x"])';
      call.failed = true;
    }

    expect(
      traceSkeletonOf(stored, {
        offeredToolNames: new Set([callMcpToolToolName]),
        deferredToolNames: new Set(),
        inputFieldsOf: () => new Set(["connection", "tool", "arguments"]),
        connectionOf: () => {},
        failureKind: undefined,
        mcpCalls: [],
      })
    ).toMatchObject({
      steps: [
        {
          toolCalls: [
            { invalidFields: [{ field: "arguments", problem: "invalid" }] },
          ],
        },
      ],
    });
  });
});

describe("the Trace route", () => {
  it("gives each step with its tool calls and no text of the Owner, no value, and no service text", async () => {
    const { ownerId, sequence } = await turnWithToolCalls(9781);

    const response = await traceRequest(
      new URLSearchParams({ ownerId, trace: String(sequence) }).toString()
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    const skeleton = Schema.decodeUnknownSync(
      Schema.fromJsonString(TraceSkeletonSchema)
    )(body);
    expect(skeleton).toMatchObject({
      sequence,
      task: "reply",
      replied: true,
    });
    expect(skeleton.steps?.[0]?.toolCalls).toEqual([
      {
        name: fakeTool.name,
        callClass: "Undoable",
        deferred: true,
        failed: true,
        failure: "service_error",
      },
      {
        name: callMcpToolToolName,
        callClass: "Read",
        failed: true,
        connection: testMcpCatalogId,
        tool: "search",
        argumentNames: ["unknown", "unknown"],
        failure: "not_connected",
      },
      {
        name: callMcpToolToolName,
        callClass: "Read",
        failed: true,
        connection: "unknown",
        failure: "no_such_connection",
      },
    ]);
    for (const text of [
      ownerText,
      serviceText,
      argumentValue,
      privateName,
      String(privateNumber),
    ]) {
      expect(body).not.toContain(text);
    }
  });

  it("answers 401 without the Operator token, 400 for a bad query, and 404 for an unknown Owner or Trace", async () => {
    const ownerId = await addOwner(9782);

    const statuses = await Promise.all([
      traceRequest(`ownerId=${ownerId}&trace=1`, null),
      traceRequest(`ownerId=${ownerId}&trace=1`, "wrong"),
      traceRequest(`ownerId=${ownerId}`),
      traceRequest(`ownerId=${ownerId}&trace=0`),
      traceRequest(`ownerId=${ownerId}&trace=1.5`),
      traceRequest("ownerId=nobody&trace=1"),
      traceRequest(`ownerId=${ownerId}&trace=999999`),
    ]);

    expect(statuses.map(({ status }) => status)).toEqual([
      401, 401, 400, 400, 400, 404, 404,
    ]);
  });
});

const newestRequest = (
  query: Record<string, string>,
  token: string | null = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request(
      `https://agent.test/operator/traces/newest?${new URLSearchParams(query)}`,
      { headers: token === null ? {} : { Authorization: `Bearer ${token}` } }
    )
  );

const newestOf = async (query: Record<string, string>) => {
  const response = await newestRequest(query);
  expect(response.status).toBe(200);
  return Schema.decodeUnknownSync(ListNewestTracesResponseSchema)(
    await response.json()
  );
};

const oneTurn = async (
  owner: { readonly ownerId: string; readonly telegramUserId: number },
  turn: number
) => {
  await telegramWebhook(
    textUpdate({ fromUserId: owner.telegramUserId, text: ownerText })
  );
  await vi.waitFor(
    async () =>
      expect(await traceSequencesOf(owner.ownerId)).toHaveLength(turn),
    { timeout: 10_000 }
  );
};

const sendTurns = async (
  owner: { readonly ownerId: string; readonly telegramUserId: number },
  turn: number,
  turns: number
) => {
  if (turn > turns) {
    return;
  }
  await oneTurn(owner, turn);
  await sendTurns(owner, turn + 1, turns);
};

const ownerWithTurns = async (telegramUserId: number, turns: number) => {
  const ownerId = await addOwner(telegramUserId);
  await sendTurns({ ownerId, telegramUserId }, 1, turns);
  return ownerId;
};

beforeEach(() => {
  resetFakes();
  fakeTool.callClass = "Undoable";
});

describe("the newest Traces route", () => {
  it("gives the newest n Traces, newest last, with no text of the Owner", async () => {
    const ownerId = await ownerWithTurns(910_201, 3);

    const all = await newestOf({ ownerId, last: "10" });
    const newest = await newestOf({ ownerId, last: "2" });

    expect(all.traces).toHaveLength(3);
    expect(newest.truncated).toBe(false);
    expect(newest.traces.map(({ sequence }) => sequence)).toEqual(
      all.traces.slice(1).map(({ sequence }) => sequence)
    );
    expect(newest.traces[1]?.sequence).toBeGreaterThan(
      newest.traces[0]?.sequence ?? 0
    );
    expect(JSON.stringify(all)).not.toContain("garden");
  });

  it("gives the Traces recorded after the time, not the Trace at that time", async () => {
    const ownerId = await ownerWithTurns(910_202, 2);

    const since = await newestOf({ ownerId, since: "2000-01-01" });
    const later = await newestOf({ ownerId, since: "2999-01-01" });

    const [first, second] = since.traces;
    const afterFirst = await newestOf({
      ownerId,
      since: first?.recordedAt ?? "",
    });

    expect(since.traces).toHaveLength(2);
    expect(since.truncated).toBe(false);
    expect(later.traces).toEqual([]);
    expect(afterFirst.traces.map(({ sequence }) => sequence)).toEqual(
      second === undefined ? [] : [second.sequence]
    );
  });

  it("shows the start reason of a Turn that starts untrusted, and none for an owner start", async () => {
    const ownerId = await ownerWithTurns(910_204, 1);
    await seedUntrustedHistory(ownerId);
    await oneTurn({ ownerId, telegramUserId: 910_204 }, 2);

    const { traces } = await newestOf({ ownerId, last: "2" });

    expect(traces.map(({ startReason }) => startReason)).toEqual([
      undefined,
      "carried_row",
    ]);
  });

  it("answers 401 without the Operator token, 400 for a bad query, and 404 for an unknown Owner", async () => {
    const ownerId = await ownerWithTurns(910_203, 1);

    const statuses = await Promise.all([
      newestRequest({ ownerId, last: "1" }, null),
      newestRequest({ ownerId }),
      newestRequest({ ownerId, last: "0" }),
      newestRequest({ ownerId, last: "51" }),
      newestRequest({ ownerId, since: "soon" }),
      newestRequest({ ownerId: "nobody", last: "1" }),
    ]).then((responses) => responses.map(({ status }) => status));

    expect(statuses).toEqual([401, 400, 400, 400, 400, 404]);
  });
});
