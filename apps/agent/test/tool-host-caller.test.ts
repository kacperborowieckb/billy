import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Exit, Fiber, Layer } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { turnTrustFollowingToolResults } from "../src/approval/turn-trust.ts";
import { ModelGateway } from "../src/model-gateway/model-gateway.ts";
import { ModelProvider } from "../src/model-gateway/model-provider.ts";
import { undecidedCallReason } from "../src/model-gateway/remote-caller-guard.ts";
import { remoteToolHost } from "../src/model-gateway/tool-host-rpc.ts";
import type { ToolHostRpc } from "../src/model-gateway/tool-host-rpc.ts";
import type { ToolHost } from "../src/model-gateway/tool-host.ts";
import { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { fakeModel, fakePrices, resetFakes, scriptModel } from "./fakes.ts";
import { jobLikeToolHost, keptWordsKey } from "./job-like-tool-host.ts";

interface JobLikeAgent {
  readonly openJobLikeToolHost: () => Promise<ToolHostRpc & Disposable>;
  readonly jobLikeTrustLevel: () => Promise<string>;
}

const jobLikeAgentOf = async (ownerId: string) => {
  const agent = await personalAgentFor(
    env.PERSONAL_AGENT,
    OwnerIdSchema.make(ownerId)
  );
  const jobLike = agent as unknown as JobLikeAgent;
  const target = await jobLike.openJobLikeToolHost();
  return {
    host: remoteToolHost(target),
    trustLevel: () => jobLike.jobLikeTrustLevel(),
    keptWords: () =>
      runInDurableObject(agent, (_, state) =>
        state.storage.kv.get<string[]>(keptWordsKey)
      ),
  };
};

const gatewayOutsideTheAgent = ModelGateway.layer.pipe(
  Layer.provide(
    Layer.succeed(UsageLedger, {
      record: () => Effect.void,
      recordToolCost: () => Effect.void,
      addToolCost: () => Effect.void,
      read: Effect.succeed([]),
      tokensSpent: () => Effect.succeed(0),
      scheduledTaskCostSpentUsd: () => Effect.succeed(0),
      selfStartedCostSpentUsd: () => Effect.succeed(0),
      ownerCostSpentUsd: () => Effect.succeed(0),
      eventPrefixCostUsd: () => Effect.succeed(0),
    })
  ),
  Layer.provide(
    Layer.succeed(ModelProvider, {
      route: () => ({
        model: fakeModel,
        reasoningEffort: "none",
        prices: fakePrices,
        supportsToolReferences: false,
      }),
    })
  )
);

const callOf = (toolName: string, word: string) => ({
  toolName,
  toolCallId: `call-${toolName}`,
  input: { word },
});

const runOf = (host: ToolHost, toolName: string, word: string) =>
  Effect.runPromiseExit(
    host.run({ ...callOf(toolName, word), modelStepKey: 1 })
  );

const statusOf = (host: ToolHost, toolName: string, word: string) =>
  Effect.runPromise(host.approvalStatusOf(callOf(toolName, word)));

const refused = expect.stringContaining(undecidedCallReason);

const failureTextOf = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(exit) ? String(exit.cause) : "";

beforeEach(() => {
  resetFakes();
});

describe("A caller outside the Personal Agent", () => {
  it("runs the model step loop while the tools run in the Personal Agent", async () => {
    const agent = await jobLikeAgentOf("owner-outside-loop");
    scriptModel([
      { callTool: "keep_word", input: { word: "milk" } },
      { callTool: "send_word", input: { word: "bread" } },
    ]);

    const reply = await Effect.runPromise(
      ModelGateway.pipe(
        Effect.flatMap((models) =>
          models.generate({
            task: "reply",
            system: "Be brief.",
            messages: [{ role: "user", content: "Keep milk" }],
            toolHost: agent.host,
            stepLimit: 4,
          })
        ),
        Effect.provide(gatewayOutsideTheAgent)
      )
    );

    expect(await agent.keptWords()).toEqual(["milk"]);
    expect(reply.awaitingApproval.map(({ name }) => name)).toEqual([
      "send_word",
    ]);
  });

  it("cannot run a call that the gate did not allow with that input, or run it twice", async () => {
    const agent = await jobLikeAgentOf("owner-ungated-run");
    const { host } = agent;

    const undecided = await runOf(host, "keep_word", "milk");
    expect(await statusOf(host, "send_word", "milk")).toBe("user-approval");
    const waiting = await runOf(host, "send_word", "milk");
    expect(await statusOf(host, "keep_word", "milk")).toBe("not-applicable");
    const otherInput = await runOf(host, "keep_word", "bread");
    const allowed = await runOf(host, "keep_word", "milk");
    const again = await runOf(host, "keep_word", "milk");

    expect([undecided, waiting, otherInput, again].map(failureTextOf)).toEqual([
      refused,
      refused,
      refused,
      refused,
    ]);
    expect(Exit.isSuccess(allowed)).toBe(true);
    expect(await agent.keptWords()).toEqual(["milk"]);
  });

  it("cannot keep untrusted text out of the Turn trust when it skips the end of a step", async () => {
    const agent = await jobLikeAgentOf("owner-skipped-step");
    const { host } = agent;

    await statusOf(host, "read_page", "news");
    await runOf(host, "read_page", "news");
    await statusOf(host, "keep_word", "milk");

    expect(await agent.trustLevel()).toBe("untrusted");
  });
});

describe("The in-process Tool Host", () => {
  it("reads the result of a call that still ran at the end of a step at the next end of a step", async () => {
    const trust = turnTrustFollowingToolResults("owner", []);
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make("owner-late-result")
    );

    const levels = await runInDurableObject(agent, (_, state) => {
      const host = jobLikeToolHost(state.storage, trust);
      return Effect.runPromise(
        Effect.gen(function* levelsEffect() {
          const running = yield* host
            .run({ ...callOf("read_page", "news"), modelStepKey: 1 })
            .pipe(Effect.forkChild({ startImmediately: true }));
          yield* host.endStep;
          const whileRunning = trust.current();
          yield* Fiber.join(running);
          yield* host.endStep;
          return [whileRunning, trust.current()];
        })
      );
    });

    expect(levels).toEqual(["owner", "untrusted"]);
  });
});
