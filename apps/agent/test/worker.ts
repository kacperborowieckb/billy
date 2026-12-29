import { env } from "cloudflare:workers";
import { Effect, Layer } from "effect";
import { z } from "zod";

import { laterTextAfterMillis } from "../browser-trial/test-site/test-site.ts";
import { pinnedToFakeCalendar } from "../control/mcp-flow/fake-calendar-catalog.ts";
import { pinnedToFakeNotion } from "../control/mcp-flow/fake-notion-catalog.ts";
import { noDecidingValues } from "../src/approval/deciding-values.ts";
import { turnTrustFollowingToolResults } from "../src/approval/turn-trust.ts";
import { modelReviewerLayer } from "../src/auto-review/model-reviewer.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { FileExtractor } from "../src/file/file-extractor.ts";
import { mcpCatalogFor } from "../src/mcp/mcp-catalog-for-env.ts";
import { mcpHubClient } from "../src/mcp/mcp-hub-client.ts";
import { agentTool, ToolFailed } from "../src/model-gateway/agent-tool.ts";
import type { AgentTool, AgentTools } from "../src/model-gateway/agent-tool.ts";
import { withEachOperation } from "../src/model-gateway/joined-tool.ts";
import { modelSecretsOf } from "../src/model-gateway/model-access.ts";
import {
  ModelAttemptTimeout,
  ModelRetryDelay,
} from "../src/model-gateway/model-call-policy.ts";
import { ModelGateway } from "../src/model-gateway/model-gateway.ts";
import { toolHostTargetOf } from "../src/model-gateway/tool-host-rpc.ts";
import { ToolPlacement } from "../src/model-gateway/tool-host.ts";
import type { OwnerId } from "../src/owner-id.ts";
import { PersonalAgent as LivePersonalAgent } from "../src/personal-agent/personal-agent.ts";
import type { TurnServices } from "../src/personal-agent/turn-services-type.ts";
import { changing } from "../src/receipt/tool-change.ts";
import { modelCallKeeperLayer } from "../src/tracing/model-call-traces.ts";
import { OperatorMetrics } from "../src/tracing/operator-metrics.ts";
import { Redactor } from "../src/tracing/redactor.ts";
import { testAiGatewayToken } from "./ai-gateway-token.ts";
import {
  isSilencedPersonalAgent,
  recordBuiltPersonalAgent,
} from "./built-durable-objects.ts";
import { testAnthropicApiKey } from "./fake-anthropic-api.ts";
import { fakeChannels } from "./fake-channels.ts";
import { fakeJobLimits } from "./fake-job-model.ts";
import { fakeModelProvider } from "./fake-model-provider.ts";
import {
  fakeOwnerBrowser,
  fakeOwnerBrowserLayer,
} from "./fake-owner-browser.ts";
import { fakePagePicturesLayer } from "./fake-page-pictures.ts";
import {
  fakeBurstWait,
  fakeCompletion,
  fakeMcpLimits,
  fakeMetrics,
  fakeModelLimits,
  fakeOperatorClients,
  fakeFileBucketOf,
  fakeForgetSteps,
  fakeReviewLimits,
  fakeStyleWriterLimits,
  fakeLastingTools,
  fakeUntappedTools,
  fakeTool,
  fakeToolApprovalExpiryMillis,
  fakeTranscription,
  fakeTraceRetention,
  fakePageReaderLayer,
  fakeWebSearchLayer,
  testTypingRepeatMillis,
} from "./fakes.ts";
import { jobLikeToolHost } from "./job-like-tool-host.ts";
import { placedAsInTest } from "./rpc-tool-placement.ts";

export { default } from "../src/index.ts";
export { OwnerComputer } from "./test-owner-computer.ts";
export { McpHub } from "./test-mcp-hub.ts";
export { BackgroundJob } from "./test-background-job.ts";
export { ToolHostRelay } from "./rpc-tool-placement.ts";

const redactorOfTests = Redactor.layer([
  env.TELEGRAM_BOT_TOKEN,
  ...modelSecretsOf({
    AI_GATEWAY_TOKEN: testAiGatewayToken,
    ANTHROPIC_API_KEY: testAnthropicApiKey,
  }),
  env.TELEGRAM_WEBHOOK_SECRET,
  env.OPERATOR_TOKEN,
]);

const keeperOfTests = modelCallKeeperLayer.pipe(Layer.provide(redactorOfTests));

export const fakeTurnServicesOf = (ownerId: OwnerId): TurnServices =>
  Layer.mergeAll(
    OperatorMetrics.layer(fakeMetrics.dataset),
    redactorOfTests,
    fakeChannels(),
    modelReviewerLayer.pipe(
      Layer.provideMerge(ModelGateway.layer),
      Layer.provide(
        Layer.sync(
          ModelAttemptTimeout,
          () => fakeModelLimits.attemptTimeoutMillis
        )
      ),
      Layer.provide(Layer.succeed(ModelRetryDelay, 1)),
      Layer.provide(fakeModelProvider),
      Layer.provide(keeperOfTests)
    ),
    fakeOwnerBrowserLayer(env.BROWSER_EXCLUDED_SITES),
    mcpHubClient(env.MCP_HUB, ownerId),
    FileExtractor.layer(() => {
      fakeTranscription.calls += 1;
      return fakeTranscription.fails
        ? Promise.reject(new Error("The fake transcription failed"))
        : Promise.resolve({
            text: fakeTranscription.text,
            transcription_info: { duration: 60 },
          });
    }).pipe(Layer.provide(fakeModelProvider), Layer.provide(keeperOfTests)),
    fakeWebSearchLayer,
    fakePageReaderLayer,
    fakePagePicturesLayer,
    Layer.succeed(ToolPlacement, placedAsInTest)
  );

const keepWordTool = (description: string) =>
  agentTool({
    description,
    inputSchema: z.object({ word: z.string() }),
    callClass: fakeTool.callClass,
    decidingValues: noDecidingValues,
    changeOf: () =>
      fakeTool.namesItsChange ? changing("new Note") : undefined,
    approvalSummary: {
      isInput: (value): value is { word: string } =>
        z.object({ word: z.string() }).safeParse(value).success,
      of: ({ word }) => Effect.succeed(`Keep the word "${word}"`),
    },
    approvalExpiryMillis: fakeToolApprovalExpiryMillis,
    execute: ({ word }) =>
      fakeTool.failWith === undefined
        ? Effect.sync(() => {
            fakeTool.kept.push(word);
            return { kept: word };
          })
        : Effect.fail(new ToolFailed({ message: fakeTool.failWith })),
  });

const fakeTools: AgentTools = {
  get [fakeTool.name]() {
    return keepWordTool(fakeTool.description);
  },
};

const withFakeOwnerTap = (name: string, tool: AgentTool): AgentTool => {
  if (fakeLastingTools.has(name)) {
    return withEachOperation(tool, (operation) => ({
      ...operation,
      callClassOf: () => "Lasting",
    }));
  }
  return fakeUntappedTools.has(name)
    ? withEachOperation(tool, (operation) => ({
        ...operation,
        ownerTapOf: () => "InTheRun",
      }))
    : tool;
};

const withFakeOwnerTaps = (tools: AgentTools): AgentTools =>
  Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [
      name,
      withFakeOwnerTap(name, tool),
    ])
  );

const entriesWithFakeReadPins = [
  pinnedToFakeNotion(["notion-fetch", "notion-get-version-changes"]),
  pinnedToFakeCalendar(["get_event", "list_events", "list_calendars"]),
];

const operatorClientsOfFakes = () => fakeOperatorClients.secret;

const useFakeTurnServices = (_env: Env, ownerId: OwnerId) =>
  fakeTurnServicesOf(ownerId);

export class PersonalAgent extends LivePersonalAgent {
  private readonly jobLikeTrust = turnTrustFollowingToolResults("owner", []);

  openJobLikeToolHost() {
    return this.runtime.runPromise(
      toolHostTargetOf(jobLikeToolHost(this.ctx.storage, this.jobLikeTrust))
    );
  }

  jobLikeTrustLevel() {
    return this.jobLikeTrust.current();
  }

  constructor(
    ...[ctx, workerEnv]: ConstructorParameters<typeof LivePersonalAgent>
  ) {
    super(ctx, workerEnv);
    recordBuiltPersonalAgent(ctx);
  }

  private earlierAlarmEnded: Promise<unknown> = Promise.resolve();

  private async oneAlarmAtATime(run: () => Promise<void>) {
    const earlierEnded = this.earlierAlarmEnded;
    const { promise, resolve } = Promise.withResolvers<undefined>();
    this.earlierAlarmEnded = promise;
    await earlierEnded;
    try {
      await run();
    } finally {
      resolve(undefined);
    }
  }

  override async alarm(...args: Parameters<LivePersonalAgent["alarm"]>) {
    await this.oneAlarmAtATime(async () => {
      if (!isSilencedPersonalAgent(this.ctx.id.name)) {
        await super.alarm(...args);
      }
    });
  }

  override async receiveMcpConnected(
    ...args: Parameters<LivePersonalAgent["receiveMcpConnected"]>
  ) {
    if (fakeCompletion.failures > 0) {
      fakeCompletion.failures -= 1;
      throw new Error("The completion failed on purpose");
    }
    await super.receiveMcpConnected(...args);
    if (fakeCompletion.failuresAfterCommit > 0) {
      fakeCompletion.failuresAfterCommit -= 1;
      throw new Error("The completion result was lost");
    }
  }

  protected override readonly turnServices = useFakeTurnServices;
  protected override readonly operatorClientsSecret = operatorClientsOfFakes;
  protected override readonly turnTools = fakeTools;
  protected override readonly shapeOwnerTools = withFakeOwnerTaps;
  protected override readonly forgetSteps = fakeForgetSteps;
  protected override readonly fileBucket = fakeFileBucketOf(this.env.FILES);
  protected override readonly mcpCatalog = mcpCatalogFor(this.env).map(
    (entry) =>
      entriesWithFakeReadPins.find(
        ({ catalogId }) => catalogId === entry.catalogId
      ) ?? entry
  );

  protected override readonly behavior = {
    ...defaultBehaviorConfig,
    browserLatePageWaitMillis: laterTextAfterMillis + 1000,
    typingRepeatMillis: testTypingRepeatMillis,
    endedJobInstanceDeleteDelayMillis: 200,
    get browserPageHoldMillis() {
      return fakeOwnerBrowser.pageHoldMillis;
    },
    get jobCostCapUsd() {
      return fakeJobLimits.jobCostCapUsd;
    },
    get jobMaxJobTurns() {
      return fakeJobLimits.jobMaxJobTurns;
    },
    get jobTimeLimitMillis() {
      return fakeJobLimits.jobTimeLimitMillis;
    },
    get jobTurnTimeLimitMillis() {
      return fakeJobLimits.jobTurnTimeLimitMillis;
    },
    get turnTimeLimitMillis() {
      return fakeModelLimits.turnTimeLimitMillis;
    },
    get burstQuietMillis() {
      return fakeBurstWait.quietMillis;
    },
    get burstMaxWaitMillis() {
      return fakeBurstWait.maxWaitMillis;
    },
    get burstMaxRestarts() {
      return fakeBurstWait.maxRestarts;
    },
    get autoReviewTimeoutMillis() {
      return fakeReviewLimits.timeoutMillis;
    },
    get autoReviewDailyTokenBudget() {
      return fakeReviewLimits.dailyTokenBudget;
    },
    get styleWriterTimeoutMillis() {
      return fakeStyleWriterLimits.timeoutMillis;
    },
    get mcpApprovalReadTimeoutMillis() {
      return fakeMcpLimits.approvalReadTimeoutMillis;
    },
    get mcpCallTimeoutMillis() {
      return fakeMcpLimits.callTimeoutMillis;
    },
    get mcpResultMaxCharacters() {
      return fakeMcpLimits.resultMaxCharacters;
    },
    get traceRetentionDays() {
      return fakeTraceRetention.days;
    },
  };
}
