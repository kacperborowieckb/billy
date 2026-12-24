import { Effect } from "effect";

import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { mcpToolServicesOf } from "./mcp-tool-services-of.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";

export const triggerToolServicesOf = (services: OwnerMessageToolServices) => {
  const { routines, notes, files, journal, schedules, preferences, behavior } =
    services;
  return {
    triggers: services.triggers,
    storedScripts: services.storedScripts,
    condition: {
      stores: { routines, notes, files, journal, schedules },
      runner: services.scriptRuns.runner,
      limits: behavior,
      timeZone: ownerTimeZone(behavior).pipe(
        Effect.provideService(OwnerPreferences, preferences),
        Effect.orDie
      ),
    },
    mcp: mcpToolServicesOf(services),
    pageReader: services.pageReader,
    recordToolCost: services.recordToolCost,
    behavior,
    recordRunUsage: services.scriptRuns.recordRunUsage,
    recordRunReads: services.scriptRuns.recordRunReads,
    progress: services.progress,
    redactor: services.redactor,
  };
};
