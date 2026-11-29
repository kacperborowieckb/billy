import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TraceSkeletonSchema } from "../src/edge/operator-contract.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { markUntrustedContent } from "../src/notes/note.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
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
        "There are many matches. Search again with more specific keywords to get the input schema of a tool."
      )
    ).toBe("too_many_matches");
    expect(traceFailureCodeOf(`Rejected \`${ownerText}\` «${ownerText}»`)).toBe(
      "other"
    );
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
      { name: fakeTool.name, failed: true, failure: "service_error" },
      {
        name: callMcpToolToolName,
        failed: true,
        connection: testMcpCatalogId,
        tool: "search",
        argumentNames: ["unknown", "unknown"],
        failure: "not_connected",
      },
      {
        name: callMcpToolToolName,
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
