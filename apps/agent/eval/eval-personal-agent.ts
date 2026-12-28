import { Layer, Schema } from "effect";

import { fakeBrowserEngine } from "../browser-trial/test-site/fake-browser-engine.ts";
import { pinnedToFakeCalendar } from "../control/mcp-flow/fake-calendar-catalog.ts";
import { pinnedToFakeNotion } from "../control/mcp-flow/fake-notion-catalog.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { BehaviorConfig } from "../src/behavior/behavior-config.ts";
import { mcpCatalogFor } from "../src/mcp/mcp-catalog-for-env.ts";
import type { OwnerId } from "../src/owner-id.ts";
import {
  PersonalAgent,
  personalAgentFor,
} from "../src/personal-agent/personal-agent.ts";
import { liveTurnServices } from "../src/personal-agent/turn-services.ts";
import { thenRearm } from "../src/schedule/schedules.ts";
import { startBackgroundRun } from "./background-run.ts";
import type {
  AgentState,
  BackgroundRunRequest,
  BackgroundRunResponse,
  ForgetJobsResponse,
  SeedRequest,
  SeedResponse,
} from "./eval-contract.ts";
import { EvalWorkerVarsSchema } from "./eval-contract.ts";
import { evalPageReader } from "./eval-pages.ts";
import { evalWebSearch } from "./eval-web-search.ts";
import { observeOwnerState, seedOwnerState } from "./owner-state.ts";

const evalBehaviorOf = (env: Env): BehaviorConfig => {
  const { EVAL_BURST_QUIET_MILLIS: burstQuietMillis } =
    Schema.decodeUnknownSync(EvalWorkerVarsSchema)(env);
  return {
    ...defaultBehaviorConfig,
    firstLookGatherMillis: 0,
    ...(burstQuietMillis === undefined ? {} : { burstQuietMillis }),
  };
};

const withModelDown = (env: Env): Env =>
  Object.assign(Object.create(env), {
    AI_GATEWAY_URL: "http://127.0.0.1:9",
    ANTHROPIC_API_URL: "http://127.0.0.1:9",
  });

const evalTurnServices = (env: Env, ownerId: OwnerId) =>
  Layer.mergeAll(
    liveTurnServices(env, ownerId),
    evalWebSearch(env.WEB_SEARCH_PROVIDER),
    evalPageReader,
    fakeBrowserEngine(env.BROWSER_EXCLUDED_SITES)
  );

const evalNotionEntry = pinnedToFakeNotion(
  notionCatalogEntry.tools.map(({ name }) => name)
);

const evalCalendarEntry = pinnedToFakeCalendar([
  "list_events",
  "list_calendars",
  "get_event",
]);

const evalCatalogEntries = [evalNotionEntry, evalCalendarEntry];

export class EvalPersonalAgent extends PersonalAgent {
  protected override readonly behavior = evalBehaviorOf(this.env);

  protected override readonly mcpCatalog = mcpCatalogFor(this.env).map(
    (entry) =>
      evalCatalogEntries.find(
        ({ catalogId }) => catalogId === entry.catalogId
      ) ?? entry
  );

  private modelIsDown = false;

  protected override readonly turnServices = (env: Env, ownerId: OwnerId) =>
    evalTurnServices(this.modelIsDown ? withModelDown(env) : env, ownerId);

  seed(request: SeedRequest): Promise<SeedResponse> {
    return this.runtime.runPromise(seedOwnerState(request));
  }

  backgroundRun(request: BackgroundRunRequest): Promise<BackgroundRunResponse> {
    this.modelIsDown =
      request.run === "reminder" && request.modelIsDown === true;
    return this.runtime.runPromise(startBackgroundRun(request).pipe(thenRearm));
  }

  observe(): Promise<AgentState> {
    return this.runtime.runPromise(observeOwnerState);
  }

  async forgetJobs(): Promise<ForgetJobsResponse> {
    const forgotten = await this.backgroundJobs().forgetEveryJob();
    return { forgottenJobCount: forgotten.length };
  }
}

export const evalPersonalAgentFor = (env: Env, ownerId: OwnerId) =>
  personalAgentFor(
    env.PERSONAL_AGENT as unknown as DurableObjectNamespace<EvalPersonalAgent>,
    ownerId
  );
