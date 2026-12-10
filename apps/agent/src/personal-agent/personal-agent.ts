import { Agent, getAgentByName } from "agents";
import type { Connection, ConnectionContext, WSMessage } from "agents";
import type { DateTime } from "effect";
import { Effect, Layer, ManagedRuntime, Option } from "effect";

import { grantsFrame, revokeGrant } from "../approval/grant-views.ts";
import type { Reviewer } from "../auto-review/reviewer.ts";
import { BackgroundJobsPort } from "../background-job/background-jobs-port.ts";
import type { JobWorkflowBinding } from "../background-job/job-workflows.ts";
import { defaultBehaviorConfig } from "../behavior/behavior-config.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { appChannelName } from "../channels/app/mobile-channel.ts";
import type { Channels } from "../channels/channels.ts";
import type { ScriptSandbox } from "../code-mode/script-runner.ts";
import { sourceSnapshotBindingOf } from "../code-mode/source-snapshot.ts";
import type {
  CostLimitWindow,
  LimitSetting,
} from "../cost-limit/cost-limit-setting.ts";
import {
  ownerCostLimitStatus,
  setOwnerCostLimit,
} from "../cost-limit/cost-limit-status.ts";
import type { DeviceSockets } from "../display-transcript/device-sockets.ts";
import type { DisplayTranscript } from "../display-transcript/display-transcript.ts";
import type { ApprovalAnswered, Event } from "../event.ts";
import type { FileExtractor } from "../file/file-extractor.ts";
import type { FileBucket } from "../file/file-objects.ts";
import type { ReceivedFile } from "../file/received-file.ts";
import { runOpenForgetSteps } from "../forget/forget-steps.ts";
import type { ForgetStep } from "../forget/forget-steps.ts";
import { mcpCatalogFor } from "../mcp/mcp-catalog-for-env.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import type { McpHubPort } from "../mcp/mcp-hub-contract.ts";
import { operatorClientOf } from "../mcp/mcp-operator-clients.ts";
import type { McpToolCopy } from "../mcp/mcp-tool-copy.ts";
import { mcpToolDefinitionsOf } from "../mcp/mcp-tool-definitions.ts";
import {
  receiveMcpConnected,
  receiveMcpConnectionState,
  receiveMcpToolCatalog,
} from "../mcp/receive-mcp-copy.ts";
import type { McpConnectedCopy } from "../mcp/receive-mcp-copy.ts";
import { noTools } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { OwnerIdSchema } from "../owner-id.ts";
import type { OwnerId } from "../owner-id.ts";
import type { PageReader } from "../page-read/page-reader.ts";
import { queryMissCounts } from "../routine/query-miss-counts.ts";
import { progressFrame } from "../routine/routine-progress.ts";
import { Schedules, thenRearm } from "../schedule/schedules.ts";
import type { AlarmClock } from "../schedule/schedules.ts";
import type { OperatorMetrics } from "../tracing/operator-metrics.ts";
import type { Redactor } from "../tracing/redactor.ts";
import { retryNotBeforeAfterRetention } from "../tracing/trace-retention.ts";
import { workerLogs } from "../tracing/worker-logs.ts";
import type { WebSearch } from "../web-search/web-search.ts";
import { showTypingOnce } from "./acknowledge.ts";
import { showApprovalDetails } from "./approval-details.ts";
import type { ApprovalDetailsPress } from "./approval-details.ts";
import { burstWaitOf } from "./burst-wait.ts";
import { inChannel, inPrimaryChannel } from "./channel-of-event.ts";
import { deliveryOfOwnerMessage } from "./delivery-of-owner-message.ts";
import {
  answerOrClose,
  closeRevokedSockets,
  deviceFrameOf,
  deviceTagsOfRequest,
  notifyConnections,
  openDeviceSocket,
} from "./device-socket.ts";
import type { RevokedSockets } from "./device-socket.ts";
import { checkTriggersThenFireSchedules } from "./due-schedule-events.ts";
import { dueTurnWork } from "./due-turn-work.ts";
import { failedTurnsSince } from "./failed-turns.ts";
import { showPickedLines } from "./line-selection-press.ts";
import type { LineSelectionPress } from "./line-selection-press.ts";
import { recordOutcomesDueAtAlarm } from "./outcome-records.ts";
import { personalAgentLayer } from "./personal-agent-layer.ts";
import { acknowledgePressAtOnce } from "./press-acknowledgement.ts";
import { receiveMessage } from "./receive-file-message.ts";
import { alarmCallback, alarmOptions, moveSdkAlarm } from "./sdk-alarm.ts";
import type { McpConnectionState } from "./storage-values.ts";
import { tendApprovals } from "./tend-approvals.ts";
import {
  newestTraceSkeletons,
  traceSkeletonFor,
} from "./trace-skeleton-read.ts";
import { liveTurnServices } from "./turn-services.ts";
import { takeTurn, unshapedTools } from "./turn.ts";

export type TurnServices = Layer.Layer<
  | Channels
  | FileExtractor
  | McpHubPort
  | ModelGateway
  | OperatorMetrics
  | Redactor
  | Reviewer
  | WebSearch
  | PageReader,
  unknown,
  UsageLedger | DisplayTranscript | DeviceSockets
>;

export type StoreConfirmation = "stored";

export class PersonalAgent extends Agent<Env> {
  readonly ownerId = OwnerIdSchema.make(this.name);

  protected readonly turnServices: (
    env: Env,
    ownerId: OwnerId
  ) => TurnServices = liveTurnServices;

  protected readonly turnTools: AgentTools = noTools;

  protected readonly shapeOwnerTools: (tools: AgentTools) => AgentTools =
    unshapedTools;

  protected readonly forgetSteps: readonly ForgetStep[] = [];

  protected readonly fileBucket: FileBucket = this.env.FILES;

  protected readonly scriptSandbox: ScriptSandbox = {
    loader: this.env.SCRIPT_LOADER,
    sourceSnapshotOf: sourceSnapshotBindingOf(this.ctx.exports),
  };

  protected readonly behavior: BehaviorConfig = defaultBehaviorConfig;

  protected readonly jobWorkflows: JobWorkflowBinding =
    this.env.BACKGROUND_JOBS;

  protected readonly mcpCatalog: McpCatalog = mcpCatalogFor(this.env);

  protected readonly operatorClientsSecret = (): string | undefined =>
    this.env.MCP_OAUTH_CLIENTS;

  private traceRetentionRetryNotBefore: Option.Option<DateTime.Utc> =
    Option.none();

  protected readonly alarmClock: AlarmClock = {
    setAt: (dueAt) => this.setAlarmAt(dueAt),
  };

  readonly runtime = ManagedRuntime.make(
    Layer.merge(
      workerLogs,
      personalAgentLayer(this.ctx.storage, this.ownerId, {
        clock: this.alarmClock,
        burstWait: () => burstWaitOf(this.behavior),
        traceRetention: () => ({
          days: this.behavior.traceRetentionDays,
          retryNotBefore: this.traceRetentionRetryNotBefore,
        }),
        endedJobDeleteDelayMillis: () =>
          this.behavior.endedJobInstanceDeleteDelayMillis,
        storedFormLimits: () => this.behavior,
        mcpCatalog: () => this.mcpCatalog,
        forgetSteps: () => this.forgetSteps,
        fileBucket: () => this.fileBucket,
        scriptSandbox: () => this.scriptSandbox,
        jobWorkflows: () => this.jobWorkflows,
        operatorClients: (catalogId) =>
          operatorClientOf(this.operatorClientsSecret(), catalogId),
        notifyDevices: notifyConnections(() => this.getConnections()),
      })
    )
  );

  private turnsRunning = 0;
  private readonly acknowledgedPresses = new Set<string>();

  private async acknowledgePress(
    event: Pick<
      ApprovalAnswered,
      "pressId" | "pendingApprovalId" | "channel" | "lineSelection"
    >
  ) {
    const acknowledged = await this.runtime.runPromise(
      acknowledgePressAtOnce(event).pipe(
        inChannel(event.channel),
        this.withTurnServices,
        Effect.catchCause((cause) =>
          Effect.logWarning("The press was not acknowledged", cause).pipe(
            Effect.as(false)
          )
        )
      )
    );
    if (acknowledged) {
      this.acknowledgedPresses.add(event.pressId);
    }
  }

  // oxlint-disable-next-line class-methods-use-this
  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  // oxlint-disable-next-line class-methods-use-this
  override shouldConnectionBeReadonly(): boolean {
    return true;
  }

  // oxlint-disable-next-line class-methods-use-this
  override getConnectionTags(
    _connection: Connection,
    context: ConnectionContext
  ): string[] {
    return deviceTagsOfRequest(context.request);
  }

  override async onConnect(connection: Connection, context: ConnectionContext) {
    await this.runtime.runPromise(
      openDeviceSocket(connection, context.request)
    );
  }

  override async onMessage(connection: Connection, message: WSMessage) {
    const frame = deviceFrameOf(connection, message);
    if (Option.isNone(frame)) {
      return;
    }
    await answerOrClose(connection, frame.value, {
      receive: (event) => this.receive(event),
      showApprovalDetails: (press) => this.showApprovalDetails(press),
      readProgress: () => this.runtime.runPromise(progressFrame(this.behavior)),
      readGrants: () => this.runtime.runPromise(grantsFrame(this.mcpCatalog)),
      revokeGrant: (grantId) =>
        this.runtime.runPromise(revokeGrant(this.mcpCatalog, grantId)),
      run: (effect) => this.runtime.runPromise(effect),
    });
  }

  closeRevokedDeviceSockets(revoked: RevokedSockets): void {
    closeRevokedSockets((tag) => this.getConnections(tag), revoked);
  }

  async receive(event: Event, file?: ReceivedFile): Promise<StoreConfirmation> {
    const isNewOwnerMessage = await this.runtime.runPromise(
      receiveMessage(this.ownerId, event, file)
    );
    if (event._tag === "ApprovalAnswered" && this.turnsRunning > 0) {
      this.ctx.waitUntil(this.acknowledgePress(event));
    }
    if (event._tag === "OwnerMessage") {
      await this.runtime.runPromise(
        Schedules.pipe(Effect.flatMap((schedules) => schedules.rearm))
      );
    }
    const { dueBurstChannels } = await this.queueTurnWhenDue();
    if (
      event._tag === "OwnerMessage" &&
      (isNewOwnerMessage || event.channel !== appChannelName) &&
      !dueBurstChannels.includes(event.channel)
    ) {
      this.ctx.waitUntil(
        this.runtime.runPromise(
          showTypingOnce(
            event.conversationId,
            this.behavior.typingRepeatMillis
          ).pipe(inChannel(event.channel), this.withTurnServices)
        )
      );
    }
    return "stored";
  }

  async showLineSelection(press: LineSelectionPress): Promise<void> {
    await this.runtime.runPromise(
      showPickedLines(press).pipe(
        inChannel(press.channel),
        this.withTurnServices
      )
    );
  }

  async showApprovalDetails(press: ApprovalDetailsPress): Promise<void> {
    await this.runtime.runPromise(
      showApprovalDetails(press).pipe(
        inChannel(press.channel),
        this.withTurnServices
      )
    );
  }

  async receiveMcpToolCatalog(
    catalogId: string,
    tools: readonly McpToolCopy[]
  ): Promise<void> {
    await this.runtime.runPromise(
      receiveMcpToolCatalog(this.mcpCatalog, catalogId, tools)
    );
  }

  async mcpToolDefinitions(catalogId: string) {
    return await this.runtime.runPromise(mcpToolDefinitionsOf(catalogId));
  }

  async receiveMcpConnected(copy: McpConnectedCopy): Promise<void> {
    await this.runtime.runPromise(
      receiveMcpConnected(this.mcpCatalog, copy).pipe(
        inPrimaryChannel,
        this.withTurnServices
      )
    );
  }

  async receiveMcpConnectionState(
    catalogId: string,
    state: McpConnectionState
  ): Promise<void> {
    await this.runtime.runPromise(
      receiveMcpConnectionState(this.mcpCatalog, catalogId, state)
    );
  }

  async traceSkeleton(sequence: number) {
    return await this.runtime.runPromise(traceSkeletonFor(sequence));
  }

  async newestTraces(since: string | undefined, last: number | undefined) {
    return await this.runtime.runPromise(newestTraceSkeletons({ since, last }));
  }

  async deliveryOfOwnerMessage(channelMessageId: string) {
    return await this.runtime.runPromise(
      deliveryOfOwnerMessage(channelMessageId)
    );
  }

  async costLimits() {
    return await this.runtime.runPromise(ownerCostLimitStatus(this.behavior));
  }

  async setCostLimit(window: CostLimitWindow, setting: LimitSetting | null) {
    return await this.runtime.runPromise(
      setOwnerCostLimit(this.behavior, window, setting)
    );
  }

  async failedTurns(since: string | undefined) {
    return await this.runtime.runPromise(failedTurnsSince(since));
  }

  async queryMissCounts() {
    return await this.runtime.runPromise(queryMissCounts());
  }

  backgroundJobs() {
    return new BackgroundJobsPort({
      run: (effect) =>
        this.runtime.runPromise(effect.pipe(thenRearm, this.withTurnServices)),
      behavior: this.behavior,
      waitUntil: (work) => this.ctx.waitUntil(work),
    });
  }

  async fireDueSchedules(): Promise<void> {
    await this.runtime.runPromise(
      retryNotBeforeAfterRetention({
        days: this.behavior.traceRetentionDays,
        retryNotBefore: this.traceRetentionRetryNotBefore,
      }).pipe(
        Effect.flatMap((retryNotBefore) =>
          Effect.sync(() => {
            this.traceRetentionRetryNotBefore = retryNotBefore;
          })
        )
      )
    );
    await this.runtime.runPromise(
      runOpenForgetSteps().pipe(
        Effect.catchCause((cause) =>
          Effect.logError("The open Forget steps did not run", cause)
        )
      )
    );
    await this.runtime.runPromise(
      tendApprovals(this.ownerId, this.behavior).pipe(this.withTurnServices)
    );
    await this.backgroundJobs().tend();
    await this.runtime.runPromise(
      recordOutcomesDueAtAlarm(
        this.ownerId,
        this.turnServices(this.env, this.ownerId)
      )
    );
    await this.runtime.runPromise(
      checkTriggersThenFireSchedules(
        this.behavior,
        Effect.promise(() => this.queueTurnWhenDue()).pipe(Effect.asVoid)
      ).pipe(this.withTurnServices)
    );
  }

  private readonly withTurnServices = <A, E, R>(
    effect: Effect.Effect<A, E, R>
  ) => effect.pipe(Effect.provide(this.turnServices(this.env, this.ownerId)));

  private async setAlarmAt(dueAt: Option.Option<DateTime.Utc>): Promise<void> {
    await moveSdkAlarm(dueAt, {
      scheduled: () => this.listSchedules(),
      cancel: (scheduleId) => this.cancelSchedule(scheduleId),
      arm: (at) => this.schedule(at, alarmCallback, undefined, alarmOptions),
    });
  }

  private async queueTurnWhenDue() {
    const { dueBurstChannels, otherEventIsPending } =
      await this.runtime.runPromise(dueTurnWork(this.behavior));
    if (dueBurstChannels.length > 0 || otherEventIsPending) {
      await this.queueTurn();
    }
    return { dueBurstChannels };
  }

  private async queueTurn(): Promise<void> {
    await this.schedule(0, "runTurn", undefined, {
      retry: { maxAttempts: 1 },
    });
  }

  async runTurn(): Promise<void> {
    this.turnsRunning += 1;
    const { nextBurstIsDue } = await this.runtime
      .runPromise(
        takeTurn(this.ownerId, this.behavior, {
          tools: this.turnTools,
          shapeOwnerTools: this.shapeOwnerTools,
          acknowledgedPresses: this.acknowledgedPresses,
        }).pipe(this.withTurnServices)
      )
      .finally(() => {
        this.turnsRunning -= 1;
      });
    if (nextBurstIsDue) {
      await this.queueTurn();
    }
  }
}

export const personalAgentFor = <Kind extends PersonalAgent>(
  namespace: DurableObjectNamespace<Kind>,
  ownerId: OwnerId
) => getAgentByName<Env, Kind>(namespace, ownerId);
