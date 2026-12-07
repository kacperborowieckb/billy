import { Result } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chosenMcpCallOf } from "../src/mcp/mcp-call-connection.ts";
import type { McpCatalogEntry } from "../src/mcp/mcp-catalog.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import type { FingerprintedMcpToolCopy } from "../src/mcp/mcp-tool-fingerprint.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import type { McpConnectionState } from "../src/personal-agent/storage-values.ts";
import { traceFailureCodeOf } from "../src/tracing/trace-failure-code.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeMcpServer, resetFakes, scriptModel } from "./fakes.ts";
import {
  approvalsOf,
  ownerWithConnection,
  pressApprove,
  say,
  statesOf,
} from "./mcp-approval-flow.ts";

const callWithNoConnection = (
  tool: string,
  args: Record<string, unknown> = {}
) => ({
  callTool: callMcpToolToolName,
  input: { tool, arguments: args },
});

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("a call_mcp_tool call with no connection", () => {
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
