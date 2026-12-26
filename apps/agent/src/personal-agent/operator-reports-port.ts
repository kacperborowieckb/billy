import { RpcTarget } from "cloudflare:workers";
import type { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { goalsReportOf } from "../goals-report/goals-report.ts";
import { queryMissCounts } from "../routine/query-miss-counts.ts";
import { wakeReasonsOfDay } from "../wake-reason/wake-reasons-of-day.ts";
import { failedTurnsSince } from "./failed-turns.ts";
import { firstMessage } from "./first-message.ts";
import type { SelfStartedBudgetBehavior } from "./self-started-budget.ts";
import {
  newestTraceSkeletons,
  traceSkeletonFor,
} from "./trace-skeleton-read.ts";

type ReportEffect =
  | ReturnType<typeof failedTurnsSince>
  | ReturnType<typeof firstMessage>
  | ReturnType<typeof goalsReportOf>
  | ReturnType<typeof newestTraceSkeletons>
  | ReturnType<typeof queryMissCounts>
  | ReturnType<typeof traceSkeletonFor>
  | ReturnType<typeof wakeReasonsOfDay>;

interface ReportHost {
  readonly run: <Value, Failure>(
    effect: Effect.Effect<Value, Failure, Effect.Services<ReportEffect>>
  ) => Promise<Value>;
  readonly behavior: Pick<BehaviorConfig, "defaultTimeZone"> &
    SelfStartedBudgetBehavior;
}

export class OperatorReportsPort extends RpcTarget {
  private readonly host: ReportHost;

  constructor(host: ReportHost) {
    super();
    this.host = host;
  }

  async traceSkeleton(sequence: number) {
    return await this.host.run(traceSkeletonFor(sequence));
  }

  async newestTraces(since: string | undefined, last: number | undefined) {
    return await this.host.run(newestTraceSkeletons({ since, last }));
  }

  async failedTurns(since: string | undefined) {
    return await this.host.run(failedTurnsSince(since));
  }

  async firstMessage() {
    return await this.host.run(firstMessage());
  }

  async queryMissCounts() {
    return await this.host.run(queryMissCounts());
  }

  async goalsReport(release: string) {
    return await this.host.run(goalsReportOf(release, this.host.behavior));
  }

  async wakeReasons(day: string) {
    return await this.host.run(wakeReasonsOfDay(day, this.host.behavior));
  }
}
