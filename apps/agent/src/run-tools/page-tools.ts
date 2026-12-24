import { Effect } from "effect";

import { billyPagesToolName } from "../billy-page/billy-page-values.ts";
import { billyPagesTool } from "../billy-page/billy-pages-tool.ts";
import type { BillyPagesToolServices } from "../billy-page/billy-pages-tool.ts";
import { laterWordsOf } from "../billy-page/later-words.ts";
import { pageSourceServicesOf } from "../billy-page/page-source-services.ts";
import { mcpServicesOf, ownerTimeZoneOf, recordingOf } from "./run-services.ts";
import { pageResearchOf } from "./tool-declaration.ts";
import type { ToolDeclaration, ToolRun } from "./tool-declaration.ts";

const billyPagesServicesOf = (run: ToolRun): BillyPagesToolServices => {
  const { services } = run;
  const { backgroundJobs, billyPages, behavior, files, scriptRuns } = services;
  return {
    ...recordingOf({ services }),
    pages: billyPages,
    undos: services.undos,
    files,
    stagePageUpdate: (jobId, update) =>
      backgroundJobs.stagePageUpdate(jobId, update).pipe(Effect.orDie),
    mcp: mcpServicesOf(run),
    pictures: services.pagePictures,
    lookAtPage: services.lookAtPage,
    refusedLooks: services.refusedLooks,
    sources: pageSourceServicesOf({
      stores: services,
      ownerTimeZone: ownerTimeZoneOf(services),
      scriptRuns,
      behavior,
    }),
    recordToolCost: services.recordToolCost,
    recordReads: (recordIds, eventId) =>
      scriptRuns
        .recordRunReads(recordIds, eventId)
        .pipe(
          Effect.andThen(files.recordTextReadsOfRecords(recordIds, eventId)),
          Effect.orDie
        ),
    behavior,
  };
};

export const pageTools: readonly ToolDeclaration[] = [
  {
    name: billyPagesToolName,
    facts: {
      reads: ["pages", "record queries"],
      changes: ["pages"],
      needsOwner: "in the chat",
    },
    make: (run) =>
      billyPagesTool(billyPagesServicesOf(run), {
        eventId: run.eventId,
        jobId: run.jobId,
        research: undefined,
        laterWords: laterWordsOf(run.burst),
      }),
  },
  {
    name: billyPagesToolName,
    facts: {
      reads: ["pages", "record queries"],
      changes: ["pages"],
      steps: "Background Job",
    },
    make: (run) =>
      billyPagesTool(billyPagesServicesOf(run), {
        eventId: run.eventId,
        jobId: run.jobId,
        research: pageResearchOf(run),
        laterWords: undefined,
      }),
  },
];
