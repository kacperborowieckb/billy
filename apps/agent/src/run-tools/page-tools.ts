import { Effect } from "effect";

import { billyPagesToolName } from "../billy-page/billy-page-values.ts";
import { billyPagesTool } from "../billy-page/billy-pages-tool.ts";
import type { BillyPagesToolServices } from "../billy-page/billy-pages-tool.ts";
import { ownerTimeZoneOf, recordingOf } from "./run-services.ts";
import type { ToolDeclaration, ToolRun } from "./tool-declaration.ts";

const billyPagesServicesOf = ({
  services,
}: ToolRun): BillyPagesToolServices => {
  const { billyPages, behavior, files, scriptRuns } = services;
  return {
    ...recordingOf({ services }),
    pages: billyPages,
    pictures: services.pagePictures,
    sources: {
      stores: services,
      runner: scriptRuns.runner,
      ownerTimeZone: ownerTimeZoneOf(services),
      reachedCostLimit: scriptRuns.reachedCostLimitOf(behavior),
      recordRunUsage: scriptRuns.recordRunUsage,
      limits: behavior,
    },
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
    make: (run) => billyPagesTool(billyPagesServicesOf(run), run.eventId),
  },
];
