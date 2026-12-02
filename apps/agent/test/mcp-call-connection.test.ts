import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Result } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { chosenMcpCallOf } from "../src/mcp/mcp-call-connection.ts";
import type { McpCatalogEntry } from "../src/mcp/mcp-catalog.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import type { FingerprintedMcpToolCopy } from "../src/mcp/mcp-tool-fingerprint.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { Conversation } from "../src/personal-agent/conversation.ts";
import type { McpConnectionState } from "../src/personal-agent/storage-values.ts";
import { traceFailureCodeOf } from "../src/tracing/trace-failure-code.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeMcpServer, fakeModel, resetFakes, scriptModel } from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  ownerWithConnection,
  pressApprove,
  say,
  statesOf,
  toolOutputOf,
} from "./mcp-approval-flow.ts";

const callWithNoConnection = (
  tool: string,
  args: Record<string, unknown> = {}
) => ({
  callTool: callMcpToolToolName,
  input: { tool, arguments: args },
});

const addSecondConnection = async (ownerId: string) =>
  expect(
    await env.MCP_HUB.getByName(ownerId).addConnection(
      secondTestMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    )
  ).toEqual({ outcome: "added" });

const sentCallInputs = () =>
  (fakeModel.doGenerateCalls.at(-1)?.prompt ?? []).flatMap((message) =>
    message.role === "assistant" && typeof message.content !== "string"
      ? message.content.flatMap((part) =>
          part.type === "tool-call" && part.toolName === callMcpToolToolName
            ? [part.input]
            : []
        )
      : []
  );

const storedRowsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (agent) =>
    agent.runtime.runPromise(
      Conversation.pipe(
        Effect.flatMap((conversation) => conversation.uncompactedRows)
      )
    )
  );

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("a call_mcp_tool call with no connection", () => {
  it("runs on the one ready Connection that has the tool, and the call holds its catalog id", async () => {
    const ownerId = await ownerWithConnection(9981);
    scriptModel([
      callWithNoConnection("fetch", { id: "page-1" }),
      { say: "Here it is" },
    ]);

    await say(9981, "fetch page 1", 0);

    expect(fakeMcpServer.calls).toEqual([
      { tool: "fetch", arguments: { id: "page-1" } },
    ]);
    expect(sentCallInputs()).toEqual([
      {
        tool: "fetch",
        arguments: { id: "page-1" },
        connection: testMcpCatalogId,
      },
    ]);
    const rows = await vi.waitFor(async () => {
      const stored = await storedRowsOf(ownerId);
      expect(stored.length).toBeGreaterThan(0);
      return stored;
    });
    expect(JSON.stringify(rows)).toContain(
      `call_mcp_tool on connection ${testMcpCatalogId}, tool fetch`
    );
  });

  it("refuses the call and names both catalog ids when two ready Connections have the tool", async () => {
    const ownerId = await ownerWithConnection(9982);
    await addSecondConnection(ownerId);
    scriptModel([
      callWithNoConnection("fetch", { id: "page-1" }),
      { say: "Which one?" },
    ]);

    await say(9982, "fetch page 1", 0);

    const output = toolOutputOf();
    expect(output).toContain(
      `More than one ready MCP Connection has a tool named \\"fetch\\", so the call was refused.`
    );
    expect(output).toContain(`${testMcpCatalogId}, ${secondTestMcpCatalogId}`);
    expect(fakeMcpServer.calls).toEqual([]);
  });

  it("refuses the call when no ready Connection has a tool with that exact name", async () => {
    await ownerWithConnection(100_096);
    scriptModel([callWithNoConnection("Fetch"), { say: "Not found" }]);

    await say(100_096, "fetch something", 0);

    expect(toolOutputOf()).toContain(
      `No ready MCP Connection has a tool named \\"Fetch\\", so the call was refused.`
    );
    expect(fakeMcpServer.calls).toEqual([]);
  });

  it("freezes the chosen catalog id in the Pending Approval, and Approve runs on that Connection", async () => {
    const ownerId = await ownerWithConnection(9984);
    scriptModel([
      callWithNoConnection("create_page", { title: "New" }),
      { say: "This waits for your Approval." },
    ]);

    await say(9984, "create a page", 0);

    const [approval] = await vi.waitFor(async () => {
      const rows = await approvalsOf(ownerId);
      expect(rows.filter((row) => row.state === "pending")).toHaveLength(1);
      return rows;
    });
    expect(JSON.parse(String(approval?.frozen_input))).toMatchObject({
      connection: testMcpCatalogId,
      tool: "create_page",
    });
    expect(approval?.summary).toContain("Test server");
    expect(fakeMcpServer.calls).toEqual([]);

    if (approval !== undefined) {
      await pressApprove(9984, approval);
    }
    await vi.waitFor(async () =>
      expect(await statesOf(ownerId)).toEqual(["executed"])
    );
    expect(fakeMcpServer.calls).toEqual([
      { tool: "create_page", arguments: { title: "New" } },
    ]);
  });
});

const entryOf = (catalogId: string): McpCatalogEntry => ({
  catalogId,
  displayName: catalogId,
  description: "A test entry.",
  serverUrl: `https://${catalogId}.example`,
  tools: [],
});

const copyOf = (name: string): FingerprintedMcpToolCopy => ({
  name,
  description: "A tool.",
  inputSchema: { type: "object" },
  annotations: {},
  fingerprint: `fingerprint-${name}`,
});

const refusalOf = (choice: Result.Result<unknown, string>) =>
  Result.match(choice, {
    onFailure: (refusal) => refusal,
    onSuccess: () => "",
  });

const servicesWith = (
  connections: readonly {
    readonly id: string;
    readonly state: McpConnectionState;
    readonly tools: readonly string[];
  }[]
) => ({
  catalog: connections.map(({ id }) => entryOf(id)),
  states: new Map(connections.map(({ id, state }) => [id, state])),
  copies: new Map(
    connections.map(({ id, tools }) => [id, tools.map(copyOf)] as const)
  ),
});

describe("the choice of a Connection", () => {
  it("keeps a connection that the call names, also when it does not have the tool", () => {
    const services = servicesWith([
      { id: "calendar", state: "ready", tools: ["create_event"] },
    ]);

    expect(
      chosenMcpCallOf(services, { connection: "notes", tool: "create_event" })
    ).toEqual(Result.succeed({ connection: "notes", tool: "create_event" }));
  });

  it("chooses only a ready Connection", () => {
    const services = servicesWith([
      { id: "calendar", state: "ready", tools: ["create_event"] },
      { id: "work_calendar", state: "needs_sign_in", tools: ["create_event"] },
    ]);

    expect(chosenMcpCallOf(services, { tool: "create_event" })).toEqual(
      Result.succeed({ tool: "create_event", connection: "calendar" })
    );
  });

  it("refuses with no ready Connection that has the tool, with a Trace failure code", () => {
    const services = servicesWith([
      { id: "calendar", state: "failed", tools: ["create_event"] },
    ]);

    const refusal = refusalOf(
      chosenMcpCallOf(services, { tool: "create_event" })
    );

    expect(refusal).toContain('"create_event", so the call was refused');
    expect(traceFailureCodeOf(refusal)).toBe("no_connection_has_tool");
  });

  it("refuses with two ready Connections that have the tool, with a Trace failure code", () => {
    const services = servicesWith([
      { id: "calendar", state: "ready", tools: ["create_event"] },
      { id: "work_calendar", state: "ready", tools: ["create_event"] },
    ]);

    const refusal = refusalOf(
      chosenMcpCallOf(services, { tool: "create_event" })
    );

    expect(refusal).toContain("calendar, work_calendar");
    expect(traceFailureCodeOf(refusal)).toBe("many_connections_have_tool");
  });
});
