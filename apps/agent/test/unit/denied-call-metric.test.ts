import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  agentTool,
  runToolEffect,
} from "../../src/model-gateway/agent-tool.ts";
import {
  alwaysAskReview,
  approvalStatusOf,
} from "../../src/model-gateway/tool-approval.ts";
import type { TurnGate } from "../../src/model-gateway/tool-approval.ts";
import { OwnerIdSchema } from "../../src/owner-id.ts";
import { deniedCallRecorder } from "../../src/personal-agent/friction-metrics.ts";
import { OperatorMetrics } from "../../src/tracing/operator-metrics.ts";

const blockedTool = agentTool({
  description: "A blocked tool",
  inputSchema: z.object({}),
  riskClass: "blocked",
  approvalSummary: {
    isInput: (value): value is Record<string, never> => value !== null,
    of: () => Effect.succeed(""),
  },
  execute: () => Effect.succeed(null),
});

const ownerId = OwnerIdSchema.make("owner-1");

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
      deniedCallRecorder(ownerId, "event-1").pipe(Effect.provide(metricsLayer))
    );
    const turnGate: TurnGate = {
      trust: {
        current: () => "owner",
        change: () => Option.none(),
        sourceConnections: () => [],
        readToolResults: () => {},
      },
      approvalMode: "AskOwner",
      deniedCall,
    };
    const status = approvalStatusOf({ blocked_tool: blockedTool }, turnGate, {
      callReview: alwaysAskReview,
      runPromise: Effect.runPromise,
    });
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
        "blocked",
      ],
      [
        "denied_call",
        "denied",
        "blocked_tool",
        "blocked_tool",
        "event-1",
        "",
        "blocked",
      ],
    ]);
  });

  it("is also written for a call that the gate denies when the tool runs", async () => {
    const observed: unknown[] = [];
    const guarded = agentTool({
      description: "A change",
      inputSchema: z.object({}),
      riskClass: "change",
      approvalSummary: {
        isInput: (value): value is Record<string, never> => value !== null,
        of: () => Effect.succeed(""),
      },
      execute: () => Effect.succeed(null),
    }).toAiSdkTool(
      runToolEffect(Effect.runPromise),
      () => ({
        _tag: "Deny",
        reason: "Not run",
        code: "review_stopped",
      }),
      {
        ranWithoutTap: undefined,
        denied: (run) => Effect.sync(() => observed.push(run)),
      }
    );

    await expect(
      guarded.execute?.({}, { toolCallId: "call-9", messages: [], context: {} })
    ).rejects.toThrow("Not run");

    expect(observed).toEqual([
      {
        toolCallId: "call-9",
        input: {},
        riskClass: "change",
        code: "review_stopped",
      },
    ]);
  });
});
