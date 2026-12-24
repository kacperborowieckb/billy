import type { ModelMessage } from "ai";
import { Effect, Option, Schema } from "effect";

import { jobControlOffersOf } from "../channels/undo-offer.ts";
import {
  assistantPartsOf,
  isToolCall,
  toolOutputsOf,
} from "../personal-agent/tool-steps.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { listBackgroundJobsToolName } from "./list-background-jobs-tool-name.ts";
import { listedStarters } from "./list-background-jobs-tool.ts";

export const jobControlOffersOfStart = (startEventId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.startedBy(startEventId)),
    Effect.map((jobIds) => jobIds.flatMap((jobId) => jobControlOffersOf(jobId)))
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

export const listedOwnJobControlOffersOf = (steps: readonly ModelMessage[]) => {
  const outputs = toolOutputsOf(steps);
  const goals = steps
    .flatMap((message) => assistantPartsOf(message).filter(isToolCall))
    .filter(({ toolName }) => toolName === listBackgroundJobsToolName)
    .flatMap(({ toolCallId }) => {
      const output = outputs.get(toolCallId);
      return output?.type === "json"
        ? Option.toArray(decodeListed(output.value))
        : [];
    })
    .flatMap(({ jobs }) => jobs)
    .filter(({ startedBy }) => startedBy !== "owner")
    .map(({ jobId, goal }) => [jobId, goal] as const);
  return [...new Map(goals)].flatMap(([jobId, goal]) =>
    jobControlOffersOf(jobId, goal)
  );
};
