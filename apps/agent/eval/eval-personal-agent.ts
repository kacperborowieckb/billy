import { Schema } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { BehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { OwnerId } from "../src/owner-id.ts";
import {
  PersonalAgent,
  personalAgentFor,
} from "../src/personal-agent/personal-agent.ts";
import type {
  AgentObservation,
  SeedRequest,
  SeedResponse,
} from "./eval-contract.ts";
import { EvalWorkerVarsSchema } from "./eval-contract.ts";
import { observeOwnerState, seedOwnerState } from "./owner-state.ts";

const evalBehaviorOf = (env: Env): BehaviorConfig => {
  const { EVAL_BURST_QUIET_MILLIS: burstQuietMillis } =
    Schema.decodeUnknownSync(EvalWorkerVarsSchema)(env);
  return burstQuietMillis === undefined
    ? defaultBehaviorConfig
    : { ...defaultBehaviorConfig, burstQuietMillis };
};

export class EvalPersonalAgent extends PersonalAgent {
  protected override readonly behavior = evalBehaviorOf(this.env);

  seed(request: SeedRequest): Promise<SeedResponse> {
    return this.runtime.runPromise(seedOwnerState(request));
  }

  observe(): Promise<AgentObservation> {
    return this.runtime.runPromise(observeOwnerState);
  }
}

export const evalPersonalAgentFor = (env: Env, ownerId: OwnerId) =>
  personalAgentFor(
    env.PERSONAL_AGENT as unknown as DurableObjectNamespace<EvalPersonalAgent>,
    ownerId
  );
