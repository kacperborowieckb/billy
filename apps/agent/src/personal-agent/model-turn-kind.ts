import type { ModelMessage } from "ai";
import type { Effect, Option } from "effect";

import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { factsOfTurn } from "../run-tools/facts-of-run.ts";
import type { RunStarter } from "../run-tools/run-facts.ts";
import type { ModelTurnTrace } from "../tracing/turn-trace.ts";
import type { WorkLogRun } from "../work-log/work-log-entries.ts";
import type { InboxEvent } from "./inbox.ts";
import type { HandOver } from "./outcome-tools.ts";
import type { ModelTurnTask } from "./storage-values.ts";
import type { TurnApprovals } from "./turn-delivery.ts";
import type { TurnPreparation } from "./turn-preparation.ts";
import type { ModelTraceInput } from "./turn-record.ts";
import type { Restart } from "./turn-restart.ts";
import type { TurnSession } from "./turn-session.ts";

export interface ModelTurnKind<Failure, Requirements> {
  readonly task: ModelTurnTask;
  readonly event: InboxEvent;
  readonly replyTo?: InboxEvent;
  readonly inputs: readonly ModelMessage[];
  readonly instructions?: readonly string[];
  readonly tools: AgentTools;
  readonly trustLevel: TrustLevel;
  readonly ownerWords?: string | undefined;
  readonly approvals?: TurnApprovals;
  readonly startedBy?: RunStarter;
  readonly runWithoutOwnerWords?: true;
  readonly needsTextReply?: boolean;
  readonly textAfterSteps?: (
    text: string,
    steps: readonly ModelMessage[]
  ) => string;
  readonly handOver?: HandOver;
  readonly traceOf: (model: ModelTraceInput) => ModelTurnTrace;
  readonly restartSection?: string;
  readonly restartBeforeDelivery?: (
    restartsDone: number
  ) => Effect.Effect<Option.Option<Restart>, Failure, Requirements>;
  readonly prepare?: Effect.Effect<TurnPreparation, Failure, Requirements>;
  readonly codeDrafts?: Effect.Effect<
    readonly DraftApproval[],
    Failure,
    Requirements
  >;
  readonly tracesSendFailure?: boolean;
  readonly workLogRun?: WorkLogRun;
}

export interface ModelTurn<Failure, Requirements> {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly session: TurnSession;
  readonly kind: ModelTurnKind<Failure, Requirements>;
}

export const starterOf = <Failure, Requirements>({
  startedBy,
  task,
}: ModelTurnKind<Failure, Requirements>) =>
  startedBy ?? factsOfTurn[task].startedBy;

export const textOfKind = <Failure, Requirements>(
  { textAfterSteps }: ModelTurnKind<Failure, Requirements>,
  text: string,
  steps: readonly ModelMessage[]
) => textAfterSteps?.(text, steps) ?? text;
