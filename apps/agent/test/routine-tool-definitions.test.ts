import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { describe, expect, it } from "vitest";

import { makeProposalTool } from "../src/approval/make-proposal-tool.ts";
import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { AgentTools } from "../src/model-gateway/agent-tool.ts";
import { toolDefinitionsOf } from "../src/model-gateway/tool-definitions.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { agentToolServices } from "../src/personal-agent/agent-tool-services.ts";
import type { Burst } from "../src/personal-agent/burst.ts";
import { ownerMessageTools } from "../src/personal-agent/owner-message-tools.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  changeRoutineToolName,
  routinesToolName,
} from "../src/routine/routine-tool-names.ts";
import { Routines } from "../src/routine/routines.ts";
import { fakeTurnServicesOf } from "./worker.ts";

const ownerId = OwnerIdSchema.make("routine-tool-definitions-owner");

const charactersPerToken = 3;

const maxGrowthTokens = 1000;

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

const withoutRoutineTools = ({
  [routinesToolName]: _routines,
  [changeRoutineToolName]: _changeRoutine,
  [makeProposalToolName]: makeProposal,
  ...others
}: AgentTools): AgentTools => {
  const { [changeRoutineToolName]: _offered, ...offered } =
    makeProposal?.offeredActionTools ?? {};
  return { ...others, [makeProposalToolName]: makeProposalTool(offered) };
};

const definitionsText = (tools: AgentTools) =>
  toolDefinitionsOf(tools).pipe(
    Effect.map((definitions) => JSON.stringify(definitions))
  );

const agent = () => personalAgentFor(env.PERSONAL_AGENT, ownerId);

const ownerMessageDefinitionsEffect = Effect.gen(
  function* ownerMessageDefinitions() {
    const services = {
      ...(yield* agentToolServices),
      behavior: defaultBehaviorConfig,
    };
    const tools = ownerMessageTools(burst, services);
    return {
      now: yield* definitionsText(tools),
      before: yield* definitionsText(withoutRoutineTools(tools)),
    };
  }
).pipe(Effect.provide(fakeTurnServicesOf(ownerId)));

const ownerMessageDefinitions = async () =>
  runInDurableObject(await agent(), (instance) =>
    instance.runtime.runPromise(ownerMessageDefinitionsEffect)
  );

const setUpRoutine = async () =>
  runInDurableObject(await agent(), (instance) =>
    instance.runtime.runPromise(
      Routines.pipe(
        Effect.flatMap((routines) =>
          routines.setUp({
            name: "Reading",
            checkIn: {
              time: "21:00",
              rhythm: { _tag: "Daily" },
              onlyIfNotLogged: true,
              nudge: true,
            },
            timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Warsaw"),
            trustLevel: "owner",
            sourceEventId: "setup-event",
          })
        )
      )
    )
  );

describe("the tool definitions of the Owner message Turn with the Routine tools", () => {
  it("grow by at most 1,000 tokens and stay the same bytes after a Routine is set up", async () => {
    const first = await ownerMessageDefinitions();
    await setUpRoutine();
    const second = await ownerMessageDefinitions();

    const growthTokens = Math.ceil(
      (first.now.length - first.before.length) / charactersPerToken
    );
    expect(growthTokens).toBeGreaterThan(0);
    expect(growthTokens).toBeLessThanOrEqual(maxGrowthTokens);
    expect(second.now).toBe(first.now);
  });
});
