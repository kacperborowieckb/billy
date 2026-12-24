import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { noDecidingValues } from "../../src/approval/deciding-values.ts";
import { reviewStoppedReason } from "../../src/approval/tool-gate.ts";
import { fixedTurnTrust } from "../../src/approval/turn-trust.ts";
import { callMcpToolToolName } from "../../src/mcp/mcp-tool-names.ts";
import { agentTool } from "../../src/model-gateway/agent-tool.ts";
import {
  aiSdkToolsOf,
  toolApprovalOf,
} from "../../src/model-gateway/ai-sdk-calls.ts";
import {
  inProcessToolHost,
  toolDeclarationsOf,
} from "../../src/model-gateway/in-process-tool-host.ts";
import { alwaysAskReview } from "../../src/model-gateway/tool-approval.ts";
import type { TurnGate } from "../../src/model-gateway/tool-approval.ts";
import { OwnerIdSchema } from "../../src/owner-id.ts";
import { deniedCallRecorder } from "../../src/personal-agent/friction-metrics.ts";
import type { KnownMcpTargets } from "../../src/personal-agent/friction-metrics.ts";
import { OperatorMetrics } from "../../src/tracing/operator-metrics.ts";

const blockedTool = agentTool({
  description: "A blocked tool",
  inputSchema: z.object({}),
  callClass: "Blocked",
  decidingValues: noDecidingValues,
  approvalSummary: {
    isInput: (value): value is Record<string, never> => value !== null,
    of: () => Effect.succeed(""),
  },
  execute: () => Effect.succeed(null),
});

const ownerId = OwnerIdSchema.make("owner-1");

const noMcpTargets: KnownMcpTargets = {
  hasConnection: () => false,
  hasTool: () => false,
};

const written: AnalyticsEngineDataPoint[] = [];

const metricsLayer = OperatorMetrics.layer({
  writeDataPoint: (point) => {
    if (point !== undefined) {
      written.push(point);
    }
  },
});

describe("the denied call data point", () => {
  it("is written once for a call whose status the gate asks for twice", async () => {
    written.length = 0;
    const deniedCall = await Effect.runPromise(
      deniedCallRecorder(ownerId, "event-1", noMcpTargets).pipe(
        Effect.provide(metricsLayer)
      )
    );
    const turnGate: TurnGate = {
      trust: {
        current: () => "owner",
        readOwnOutsideText: () => false,
        change: () => Option.none(),
        sourceConnections: () => [],
        ownAccountsRead: () => [],
        isFoundUrl: () => false,
        ownerWords: () => Option.none(),
        gotUntrustedFileText: () => false,
        mayHoldPrivateText: () => false,
        knowsPrivateText: () => false,
        readToolResults: () => {},
      },
      approvalMode: "AskOwner",
      deniedCall,
    };
    const status = toolApprovalOf(
      inProcessToolHost({
        tools: { blocked_tool: blockedTool },
        turnGate,
      }),
      Effect.runPromise
    );
    const toolCall = {
      toolCallId: "call-1",
      toolName: "blocked_tool",
      input: {},
    };

    await status({ toolCall });
    await status({ toolCall });
    await status({ toolCall: { ...toolCall, toolCallId: "call-2" } });

    expect(written.map(({ blobs }) => blobs)).toEqual([
      [
        "denied_call",
        "denied",
        "blocked_tool",
        "blocked_tool",
        "event-1",
        "",
        "Blocked",
      ],
      [
        "denied_call",
        "denied",
        "blocked_tool",
        "blocked_tool",
        "event-1",
        "",
        "Blocked",
      ],
    ]);
  });

  it("is also written for a call that the gate denies when the tool runs", async () => {
    const observed: unknown[] = [];
    const changeTool = agentTool({
      description: "A change",
      inputSchema: z.object({}),
      callClass: "Undoable",
      decidingValues: noDecidingValues,
      approvalSummary: {
        isInput: (value): value is Record<string, never> => value !== null,
        of: () => Effect.succeed(""),
      },
      execute: () => Effect.succeed(null),
    });
    const stoppedReview = { ...alwaysAskReview, stopsTurn: () => true };
    const tools = { change_tool: changeTool };
    const { change_tool: guarded } = aiSdkToolsOf(
      await Effect.runPromise(toolDeclarationsOf(tools)),
      inProcessToolHost({
        tools,
        turnGate: {
          trust: fixedTurnTrust("owner"),
          approvalMode: "AskOwner",
          callReview: stoppedReview,
          deniedCall: ({ toolName: _toolName, ...run }) =>
            Effect.sync(() => observed.push(run)),
        },
      }),
      Effect.runPromise
    );

    await expect(
      guarded?.execute?.(
        {},
        { toolCallId: "call-9", messages: [], context: {} }
      )
    ).rejects.toThrow(reviewStoppedReason);

    expect(observed).toEqual([
      {
        toolCallId: "call-9",
        input: {},
        callClass: "Undoable",
        code: "review_stopped",
      },
    ]);
  });

  it("names an MCP tool and Connection only when they are in the catalog", async () => {
    written.length = 0;
    const known: KnownMcpTargets = {
      hasConnection: (catalogId) => catalogId === "calendar",
      hasTool: (_, toolName) => toolName === "list_events",
    };
    const deniedCall = await Effect.runPromise(
      deniedCallRecorder(ownerId, "event-2", known).pipe(
        Effect.provide(metricsLayer)
      )
    );
    const mcpCall = (toolCallId: string, connection: string, tool: string) =>
      Effect.runPromise(
        deniedCall({
          toolCallId,
          toolName: callMcpToolToolName,
          input: { connection, tool },
          callClass: "Read",
          code: "other_connection",
        })
      );

    await mcpCall("a", "calendar", "list_events");
    await mcpCall("b", "calendar", "SECRETTEXTINTOOL");
    await mcpCall("c", "SECRETTEXTINCONNECTION", "list_events");

    expect(written.map(({ blobs }) => [blobs?.[3], blobs?.[5]])).toEqual([
      ["list_events", "calendar"],
      [callMcpToolToolName, "calendar"],
      [callMcpToolToolName, ""],
    ]);
  });

  it("never fails the denial when the preparation of the point fails", async () => {
    written.length = 0;
    const throwing: KnownMcpTargets = {
      hasConnection: () => {
        throw new Error("catalog is not available");
      },
      hasTool: () => false,
    };
    const deniedCall = await Effect.runPromise(
      deniedCallRecorder(ownerId, "event-3", throwing).pipe(
        Effect.provide(metricsLayer)
      )
    );

    await expect(
      Effect.runPromise(
        deniedCall({
          toolCallId: "d",
          toolName: callMcpToolToolName,
          input: { connection: "calendar", tool: "list_events" },
          callClass: "Read",
          code: "other_connection",
        })
      )
    ).resolves.toBeUndefined();
    expect(written).toEqual([]);
  });
});
