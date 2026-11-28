import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "vitest";

import { AllowRules } from "../src/approval/allow-rules.ts";
import { riskClassified } from "../src/approval/risk-class.ts";
import { gateDecisionOf } from "../src/approval/tool-gate.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";

const subject = {
  catalogId: "test_server",
  tool: "create_page",
  fingerprint: "reviewed",
};

const withRules = async <A, E>(
  agentName: string,
  effect: Effect.Effect<A, E, AllowRules | Journal>
) => {
  const ownerId = OwnerIdSchema.make(agentName);
  const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
  return runInDurableObject(agent, (_, state) => {
    const journal = Journal.layer(ownerId);
    const services = Layer.mergeAll(
      AllowRules.layer.pipe(Layer.provide(journal)),
      journal
    ).pipe(
      Layer.provide(AgentStorage.layer(state.storage)),
      Layer.provideMerge(TestClock.layer())
    );
    return Effect.runPromise(effect.pipe(Effect.provide(services)));
  });
};

const startedNow = Effect.gen(function* startedNowEffect() {
  yield* (yield* AllowRules).start({
    eventId: "press",
    allowRuleId: "rule",
    subject,
    expiresAt: DateTime.add(yield* DateTime.now, {
      milliseconds: defaultBehaviorConfig.allowRuleMillis,
    }),
  });
});

describe("the time of an allow rule", () => {
  it("is 30 minutes from the press", async () => {
    const found = await withRules(
      "allow-rule-time",
      Effect.gen(function* timeEffect() {
        const rules = yield* AllowRules;
        yield* startedNow;
        yield* TestClock.adjust("29 minutes");
        yield* TestClock.adjust(59_999);
        const lastMillisecond = yield* rules.activeRuleFor(subject);
        yield* rules.endExpired;
        yield* TestClock.adjust(1);
        const atTheEnd = yield* rules.activeRuleFor(subject);
        yield* rules.endExpired;
        const ended = yield* (yield* Journal).readOfKind("AllowRuleEnded");
        return {
          lastMillisecond,
          atTheEnd,
          reasons: ended.map(({ record }) => record),
        };
      })
    );

    expect(found.lastMillisecond).toEqual(Option.some("rule"));
    expect(found.atTheEnd).toEqual(Option.none());
    expect(found.reasons).toMatchObject([{ reason: "expired" }]);
  });

  it("is the reason of the end when a later change finds the rule after it", async () => {
    const ended = await withRules(
      "allow-rule-ended-late",
      Effect.gen(function* lateEffect() {
        const rules = yield* AllowRules;
        yield* startedNow;
        yield* TestClock.adjust(defaultBehaviorConfig.allowRuleMillis);
        yield* rules.endRejected("late-press", subject);
        return yield* (yield* Journal).readOfKind("AllowRuleEnded");
      })
    );

    expect(ended.map(({ record }) => record)).toMatchObject([
      { eventId: "allow-rule-ended:rule", reason: "expired" },
    ]);
  });

  it("covers only its Connection, its tool, and its definition", async () => {
    const found = await withRules(
      "allow-rule-scope",
      Effect.gen(function* scopeEffect() {
        const rules = yield* AllowRules;
        yield* startedNow;
        return yield* Effect.all([
          rules.activeRuleFor(subject),
          rules.activeRuleFor({ ...subject, catalogId: "second_test_server" }),
          rules.activeRuleFor({ ...subject, tool: "slow_write" }),
          rules.activeRuleFor({ ...subject, fingerprint: "changed" }),
        ]);
      })
    );

    expect(found).toEqual([
      Option.some("rule"),
      Option.none(),
      Option.none(),
      Option.none(),
    ]);
  });
});

const approveCall = {
  tool: {
    ...riskClassified("needsApproval"),
    marksItsWorkUntrusted: () => false,
    hasCodeWrittenInput: false,
    outsideDestinationsOf: () => ["test_server"],
    allowRuleSubjectOf: () => subject,
  },
  input: {},
  trustLevel: "untrusted",
  sourceConnections: ["test_server"],
  asksOwnerForApproval: true,
} as const;

describe("the gate of a call that a rule can allow", () => {
  it("checks the rule only after the source rule, and only in a Turn that can ask the Owner", () => {
    expect(gateDecisionOf(approveCall)).toEqual({
      _tag: "CheckAllowRule",
      subject,
    });
    expect(
      gateDecisionOf({ ...approveCall, sourceConnections: ["notion"] })
    ).toEqual({ _tag: "AskOwner" });
    expect(
      gateDecisionOf({ ...approveCall, asksOwnerForApproval: false })
    ).toEqual({ _tag: "AskOwner" });
  });
});
