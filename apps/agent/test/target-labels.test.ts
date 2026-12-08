import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { agentToolServices } from "../src/personal-agent/agent-tool-services.ts";
import type { Burst } from "../src/personal-agent/burst.ts";
import { ownerMessageTools } from "../src/personal-agent/owner-message-tools.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { fakeTurnServicesOf } from "./worker.ts";

const ownerId = OwnerIdSchema.make("target-labels-owner");

const burst: Burst = [
  {
    _tag: "OwnerMessage",
    eventId: "event-1",
    sequence: 1,
    receivedAt: "2026-12-06T09:00:00.000Z",
    state: "pending",
    channel: "telegram",
    channelUpdateId: "update-1",
    conversationId: "1",
    channelMessageId: "1",
    text: "hello",
    sentAt: "2026-12-06T09:00:00.000Z",
  },
];

const unlabelledUndoableTools = Effect.gen(function* unlabelledTools() {
  const services = {
    ...(yield* agentToolServices),
    behavior: defaultBehaviorConfig,
  };
  return Object.entries(ownerMessageTools(burst, services))
    .filter(([, tool]) => tool.declaresUndoable === true)
    .filter(([, tool]) => tool.targetLabelOf === undefined)
    .map(([name]) => name);
}).pipe(Effect.provide(fakeTurnServicesOf(ownerId)));

describe("the target label of a tool", () => {
  it("is given by each undoable tool", async () => {
    const unlabelled = await runInDurableObject(
      await personalAgentFor(env.PERSONAL_AGENT, ownerId),
      (instance) => instance.runtime.runPromise(unlabelledUndoableTools)
    );

    expect(unlabelled).toEqual([]);
  });
});
