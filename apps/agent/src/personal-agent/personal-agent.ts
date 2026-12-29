import { Agent, getAgentByName } from "agents";
import type { Connection, ConnectionContext, WSMessage } from "agents";
import type { DateTime } from "effect";
import { Effect, Layer, ManagedRuntime, Option } from "effect";

import { grantsFrame, revokeGrant } from "../approval/grant-views.ts";
import { BackgroundJobsPort } from "../background-job/background-jobs-port.ts";
import type { JobWorkflowBinding } from "../background-job/job-workflows.ts";
import { defaultBehaviorConfig } from "../behavior/behavior-config.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BillyPagesPort } from "../billy-page/billy-pages-port.ts";
import { withSilentChannels } from "../channels/silent-channels.ts";
import type { ScriptSandbox } from "../code-mode/script-runner.ts";
import { scriptSandboxOf } from "../code-mode/script-sandbox.ts";
import type {
  CostLimitWindow,
  LimitSetting,
} from "../cost-limit/cost-limit-setting.ts";
import {
  ownerCostLimitStatus,
  setOwnerCostLimit,
} from "../cost-limit/cost-limit-status.ts";
import type { ApprovalAnswered, Event } from "../event.ts";
import type { FileBucket } from "../file/file-objects.ts";
import type { ReceivedFile } from "../file/received-file.ts";
import { runOpenForgetStepsAtAlarm } from "../forget/forget-steps.ts";
import type { ForgetStep } from "../forget/forget-steps.ts";
import { LabRunsPort } from "../lab/lab-runs-port.ts";
import { LiveViewPort } from "../live-view/live-view-port.ts";
import { mcpCatalogFor } from "../mcp/mcp-catalog-for-env.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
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
import { OwnerIdSchema } from "../owner-id.ts";
import type { OwnerId } from "../owner-id.ts";
import { startDueReminderChecks } from "../reminder-check/run-reminder-checks.ts";
import { progressFrame } from "../routine/routine-progress.ts";
import { Schedules, thenRearm } from "../schedule/schedules.ts";
import type { AlarmClock } from "../schedule/schedules.ts";
import { retryNotBeforeAfterRetention } from "../tracing/trace-retention.ts";
import { workerLogs } from "../tracing/worker-logs.ts";
import { showApprovalDetails } from "./approval-details.ts";
import type { ApprovalDetailsPress } from "./approval-details.ts";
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
import { showPickedLines } from "./line-selection-press.ts";
import type { LineSelectionPress } from "./line-selection-press.ts";
import { OperatorReportsPort } from "./operator-reports-port.ts";
import { recordOutcomesDueAtAlarm } from "./outcome-records.ts";
import { closeForEndedAccess, OwnerAccessPort } from "./owner-access-port.ts";
import { ownerAccess } from "./owner-access.ts";
import { personalAgentLayer } from "./personal-agent-layer.ts";
import type { AgentWork } from "./personal-agent-layer.ts";
import {
  acknowledgePressAtOnce,
  pressNotAcknowledged,
} from "./press-acknowledgement.ts";
import { receiveInAgent } from "./receive-in-agent.ts";
import type { StoreConfirmation } from "./receive-in-agent.ts";
import { unshapedTools } from "./reply-request.ts";
import { alarmCallback, alarmOptions, moveSdkAlarm } from "./sdk-alarm.ts";
import type { McpConnectionState } from "./storage-values.ts";
import { tendApprovals } from "./tend-approvals.ts";
import { TimeZonePort } from "./time-zone-port.ts";
import type { TurnServices } from "./turn-services-type.ts";
import { liveTurnServices } from "./turn-services.ts";
import { takeTurn } from "./turn.ts";

export type { StoreConfirmation } from "./receive-in-agent.ts";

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

  protected readonly scriptSandbox: ScriptSandbox = scriptSandboxOf(
    this.env.SCRIPT_LOADER
  );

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
        behavior: () => this.behavior,
        traceRetentionRetryNotBefore: () => this.traceRetentionRetryNotBefore,
        mcpCatalog: () => this.mcpCatalog,
        forgetSteps: () => this.forgetSteps,
        destroyComputer: () => this.destroyComputer(),
        fileBucket: () => this.fileBucket,
        scriptSandbox: () => this.scriptSandbox,
        jobWorkflows: () => this.jobWorkflows,
        operatorClients: (catalogId) =>
          operatorClientOf(this.operatorClientsSecret(), catalogId),
        notifyDevices: notifyConnections(() => this.getConnections()),
        stayAwake: () => this.keepAlive(),
      })
    )
  );

  private readonly access = ownerAccess(this.ctx.storage);

  private turnsRunning = 0;
  private readonly acknowledgedPresses = new Set<string>();

  private async acknowledgePress(event: ApprovalAnswered) {
    const acknowledged = await this.runtime.runPromise(
      acknowledgePressAtOnce(event).pipe(
        inChannel(event.channel),
        this.withTurnServices,
        Effect.catchCause(pressNotAcknowledged)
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
    if (this.access.hasEnded()) {
      closeForEndedAccess(connection);
      return;
    }
    await this.runtime.runPromise(
      openDeviceSocket(connection, context.request)
    );
  }

  override async onMessage(connection: Connection, message: WSMessage) {
    if (this.access.hasEnded()) {
      closeForEndedAccess(connection);
      return;
    }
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

  ownerAccess() {
    return new OwnerAccessPort({
      access: this.access,
      connections: () => this.getConnections(),
      backgroundJobs: () => this.backgroundJobs(),
      destroyComputer: () => this.destroyComputer(),
      startAgain: () => this.rearmSchedules().then(() => this.queueTurn()),
      storage: this.ctx.storage,
      abort: (reason) => this.ctx.abort(reason),
    });
  }

  private async destroyComputer(): Promise<void> {
    await this.env.OWNER_COMPUTER.getByName(this.ownerId).destroyMachine();
  }

  private async rearmSchedules(): Promise<void> {
    await this.runtime.runPromise(
      Schedules.pipe(Effect.flatMap((schedules) => schedules.rearm))
    );
  }

  receive(event: Event, file?: ReceivedFile): Promise<StoreConfirmation> {
    return this.access.hasEnded()
      ? Promise.resolve("access_ended")
      : receiveInAgent(
          {
            ownerId: this.ownerId,
            behavior: this.behavior,
            runForValue: (work) => this.runtime.runPromise(work),
            run: this.runWork,
            runInBackground: this.workInBackground,
            acknowledgePress: (press) => {
              if (this.turnsRunning > 0) {
                this.ctx.waitUntil(this.acknowledgePress(press));
              }
            },
            rearmSchedules: () => this.rearmSchedules(),
            queueTurnWhenDue: () => this.queueTurnWhenDue(),
          },
          event,
          file
        );
  }

  async showLineSelection(press: LineSelectionPress): Promise<void> {
    await this.runWork(showPickedLines(press).pipe(inChannel(press.channel)));
  }

  async showApprovalDetails(press: ApprovalDetailsPress): Promise<void> {
    await this.runWork(
      showApprovalDetails(press).pipe(inChannel(press.channel))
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
    await this.runWork(
      receiveMcpConnected(this.mcpCatalog, this.behavior, copy).pipe(
        inPrimaryChannel
      )
    );
  }

  receiveMcpConnectionState(catalogId: string, state: McpConnectionState) {
    return this.runtime.runPromise(
      receiveMcpConnectionState(this.mcpCatalog, catalogId, state)
    );
  }

  deliveryOfOwnerMessage(channelMessageId: string) {
    return this.runtime.runPromise(deliveryOfOwnerMessage(channelMessageId));
  }

  async costLimits() {
    return await this.runtime.runPromise(ownerCostLimitStatus(this.behavior));
  }

  async setCostLimit(window: CostLimitWindow, setting: LimitSetting | null) {
    return await this.runtime.runPromise(
      setOwnerCostLimit(this.behavior, window, setting)
    );
  }

  timeZones() {
    return new TimeZonePort({
      behavior: this.behavior,
      run: (work) => this.runtime.runPromise(work),
      runInBackground: this.workInBackground,
    });
  }

  operatorReports() {
    return new OperatorReportsPort({
      run: (effect) => this.runtime.runPromise(effect),
      behavior: this.behavior,
    });
  }

  labRuns() {
    return new LabRunsPort(this.runWork);
  }

  billyPages() {
    return new BillyPagesPort(this.openViewHost());
  }

  liveView() {
    return new LiveViewPort(this.openViewHost());
  }

  backgroundJobs() {
    return new BackgroundJobsPort({
      run: (effect) =>
        this.runtime.runPromise(effect.pipe(thenRearm, this.withTurnServices)),
      behavior: this.behavior,
      mayMessageOwner: () => !this.access.hasEnded(),
      queueTurnWhenDue: () => this.queueTurnWhenDue(),
      waitUntil: (work) => this.ctx.waitUntil(work),
    });
  }

  async fireDueSchedules(): Promise<void> {
    if (this.access.hasEnded()) {
      return;
    }
    this.traceRetentionRetryNotBefore = await this.runtime.runPromise(
      retryNotBeforeAfterRetention({
        days: this.behavior.traceRetentionDays,
        retryNotBefore: this.traceRetentionRetryNotBefore,
      })
    );
    await this.runtime.runPromise(runOpenForgetStepsAtAlarm);
    await this.runWork(tendApprovals(this.ownerId, this.behavior));
    await this.backgroundJobs().tend();
    await this.runtime.runPromise(
      recordOutcomesDueAtAlarm(
        this.ownerId,
        this.turnServices(this.env, this.ownerId)
      )
    );
    await this.runtime.runPromise(
      startDueReminderChecks(this.behavior, this.workInBackground)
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
  ) =>
    Effect.suspend(() => {
      const services = this.turnServices(this.env, this.ownerId);
      return Effect.provide(
        effect,
        this.access.hasEnded() ? withSilentChannels(services) : services
      );
    });

  private readonly runWork = <A, E>(
    work: Effect.Effect<A, E, Effect.Services<AgentWork>>
  ) => this.runtime.runPromise(work.pipe(this.withTurnServices));

  private openViewHost() {
    return {
      run: this.runWork,
      behavior: this.behavior,
      mayOpen: () => !this.access.hasEnded(),
    };
  }

  private readonly workInBackground = (work: AgentWork) =>
    this.ctx.waitUntil(this.runWork(work));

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
    await this.schedule(0, "runTurn", undefined, { retry: { maxAttempts: 1 } });
  }

  async runTurn(): Promise<void> {
    if (this.access.hasEnded()) {
      return;
    }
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
