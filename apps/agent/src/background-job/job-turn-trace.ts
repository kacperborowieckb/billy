import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import type { StartTrust } from "../approval/start-trust.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { toolDefinitionsOf } from "../model-gateway/tool-definitions.ts";
import { tracedPartsOf } from "../personal-agent/traced-parts.ts";
import { modelTraceOf } from "../personal-agent/turn-record.ts";
import { offeredToolsOfDefinitions } from "../tracing/offered-tools.ts";
import { Redactor } from "../tracing/redactor.ts";
import { tracedRequestOf } from "../tracing/traced-request.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import type { JobTurnTrace } from "../tracing/turn-trace.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { modelOutcomeOf } from "./job-turn-outcome.ts";
import type { JobTurnRun } from "./job-turn-target.ts";

export interface TracedJobTurn {
  readonly job: Pick<BackgroundJob, "jobId" | "origin">;
  readonly parent: NonNullable<JobTurnTrace["parent"]>;
  readonly stepNumber: number;
  readonly part?: number;
  readonly eventId: string;
  readonly system: string;
  readonly messages: readonly ModelMessage[];
  readonly earlierSteps: readonly ModelMessage[];
  readonly tools: AgentTools;
  readonly trust: TurnTrust;
  readonly start: StartTrust;
}

export const recordJobTurnTrace = Effect.fnUntraced(
  function* recordJobTurnTrace(turn: TracedJobTurn, run: JobTurnRun) {
    const redactor = yield* Redactor;
    const traces = yield* TurnTraces;
    const outcome = modelOutcomeOf(run);
    const tracedRequest = yield* tracedRequestOf(
      {
        task: "background_job",
        system: turn.system,
        tools: turn.tools,
        tail: [...turn.messages, ...turn.earlierSteps],
      },
      redactor
    );
    const trace: JobTurnTrace = {
      ...modelTraceOf({
        request: tracedRequest.pointer,
        outcome,
        tools: turn.tools,
        modelLatencyMillis: run.latencyMillis,
        redactor,
        startReason: Option.getOrUndefined(turn.start.startReason),
        trustLevelChange: Option.getOrUndefined(turn.trust.change()),
      }),
      eventId: turn.eventId,
      task: "job_turn",
      jobId: turn.job.jobId,
      jobStart: turn.job.origin,
      parent: turn.parent,
      stepNumber: turn.stepNumber,
      ...(turn.part === undefined ? {} : { part: turn.part }),
      offeredTools: offeredToolsOfDefinitions(
        yield* toolDefinitionsOf(turn.tools)
      ),
      result: outcome._tag === "Replied" ? "model_replied" : "model_failed",
    };
    yield* traces.recordModelTurn({
      trace,
      ...(yield* tracedPartsOf(tracedRequest, outcome, redactor)),
    });
  }
);
