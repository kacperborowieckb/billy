import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { AgentTools } from "../src/model-gateway/agent-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { agentToolServices } from "../src/personal-agent/agent-tool-services.ts";
import type { Burst } from "../src/personal-agent/burst.ts";
import { ownerMessageTools } from "../src/personal-agent/owner-message-tools.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { proactiveTools } from "../src/personal-agent/proactive-tools.ts";
import { scheduledTaskTools } from "../src/personal-agent/scheduled-task-tools.ts";
import { fakeTurnServicesOf } from "./worker.ts";

const burstOf = (forwardOrigin?: string): Burst => [
  {
    _tag: "OwnerMessage",
    eventId: "event-1",
    sequence: 1,
    receivedAt: "2026-11-21T09:00:00.000Z",
    state: "pending",
    channel: "telegram",
    channelUpdateId: "update-1",
    conversationId: "1",
    channelMessageId: "1",
    text: "hello",
    sentAt: "2026-11-21T09:00:00.000Z",
    ...(forwardOrigin === undefined ? {} : { forwardOrigin }),
  },
];

export const everyToolSet = async (): Promise<Record<string, AgentTools>> =>
  runInDurableObject(
    await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make("every-tool-set-owner")
    ),
    (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* everyToolSetEffect() {
          const services = {
            ...(yield* agentToolServices),
            behavior: defaultBehaviorConfig,
          };
          return {
            ownerMessage: ownerMessageTools(burstOf(), services),
            forwardedMessage: ownerMessageTools(burstOf("Ana"), services),
            proactive: proactiveTools("event-1", services),
            scheduledTask: scheduledTaskTools("event-1", services),
          };
        }).pipe(
          Effect.provide(
            fakeTurnServicesOf(OwnerIdSchema.make("every-tool-set-owner"))
          )
        )
      )
  );
