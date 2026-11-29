import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TraceSkeletonSchema } from "../src/edge/operator-contract.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { markUntrustedContent } from "../src/notes/note.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { shownCodeText } from "../src/tracing/trace-skeleton.ts";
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
            arguments: { query: argumentValue },
          },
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

describe("the code text of a Trace skeleton", () => {
  it("removes Untrusted Content, hides quoted values, and cuts the text", () => {
    expect(
      shownCodeText(
        `There is no MCP Connection with the id "${ownerText}". ${markUntrustedContent(serviceText)} Fix it.`
      )
    ).toBe(
      'There is no MCP Connection with the id "…". [Untrusted Content removed] Fix it.'
    );
    expect(shownCodeText("x".repeat(400))).toHaveLength(301);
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
      expect.objectContaining({
        name: fakeTool.name,
        failed: true,
        failure: expect.stringContaining("[Untrusted Content removed]"),
      }),
      expect.objectContaining({
        name: callMcpToolToolName,
        connection: testMcpCatalogId,
        tool: "search",
        argumentNames: ["query"],
      }),
    ]);
    for (const text of [ownerText, serviceText, argumentValue]) {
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
