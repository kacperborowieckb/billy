import type { ModelMessage } from "ai";
import { Effect, Option, Schema } from "effect";

import { jobStopOfferOf } from "../channels/undo-offer.ts";
import {
  assistantPartsOf,
  isToolCall,
  toolOutputsOf,
} from "../personal-agent/tool-steps.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { listBackgroundJobsToolName } from "./list-background-jobs-tool-name.ts";

export const jobStopOffersOf = (startEventId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.startedBy(startEventId)),
    Effect.map((jobIds) => jobIds.map(jobStopOfferOf))
  );

const decodeListed = Schema.decodeUnknownOption(
  Schema.Struct({
    jobs: Schema.Array(
      Schema.Struct({
        jobId: Schema.String,
        startedBy: Schema.Literals(["billy", "owner"]),
      })
    ),
  })
);

export const listedGoalJobStopOffersOf = (steps: readonly ModelMessage[]) => {
  const outputs = toolOutputsOf(steps);
  const jobIds = steps
    .flatMap((message) => assistantPartsOf(message).filter(isToolCall))
    .filter(({ toolName }) => toolName === listBackgroundJobsToolName)
    .flatMap(({ toolCallId }) => {
      const output = outputs.get(toolCallId);
      return output?.type === "json"
        ? Option.toArray(decodeListed(output.value))
        : [];
    })
    .flatMap(({ jobs }) => jobs)
    .filter(({ startedBy }) => startedBy === "billy")
    .map(({ jobId }) => jobId);
  return [...new Set(jobIds)].map(jobStopOfferOf);
};
