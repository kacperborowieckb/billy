import type { ModelMessage } from "ai";
import { Effect, Option, Schema } from "effect";

import { showJobOfferOf } from "../channels/undo-offer.ts";
import {
  assistantPartsOf,
  isToolCall,
  toolOutputsOf,
} from "../personal-agent/tool-steps.ts";
import { callKeyOf } from "../run-tools/call-names.ts";
import { backgroundJobsOperationKey } from "./background-jobs-tool-names.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { listedStarters } from "./list-background-jobs-tool.ts";

export const showJobOffersOfStart = (startEventId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.startedBy(startEventId)),
    Effect.map((jobIds) => jobIds.map((jobId) => showJobOfferOf(jobId)))
  );

const decodeListed = Schema.decodeUnknownOption(
  Schema.Struct({
    jobs: Schema.Array(
      Schema.Struct({
        jobId: Schema.String,
        startedBy: Schema.Literals(listedStarters),
        goal: Schema.String,
      })
    ),
  })
);

export const listedOwnShowJobOffersOf = (steps: readonly ModelMessage[]) => {
  const outputs = toolOutputsOf(steps);
  const goals = steps
    .flatMap((message) => assistantPartsOf(message).filter(isToolCall))
    .filter((call) => callKeyOf(call) === backgroundJobsOperationKey("list"))
    .flatMap(({ toolCallId }) => {
      const output = outputs.get(toolCallId);
      return output?.type === "json"
        ? Option.toArray(decodeListed(output.value))
        : [];
    })
    .flatMap(({ jobs }) => jobs)
    .filter(({ startedBy }) => startedBy !== "owner")
    .map(({ jobId, goal }) => [jobId, goal] as const);
  return [...new Map(goals)].map(([jobId, goal]) =>
    showJobOfferOf(jobId, goal)
  );
};
