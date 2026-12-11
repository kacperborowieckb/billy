import { Effect } from "effect";
import type { Option } from "effect";

import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { triggerToolName } from "../trigger/trigger-values.ts";
import { triggersTool } from "../trigger/triggers-tool.ts";
import type { Burst } from "./burst.ts";
import { mcpToolServicesOf } from "./mcp-tool-services-of.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";

export const triggerToolServicesOf = (services: OwnerMessageToolServices) => {
  const { routines, notes, files, journal, preferences, behavior } = services;
  return {
    triggers: services.triggers,
    storedScripts: services.storedScripts,
    condition: {
      stores: { routines, notes, files, journal },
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

export const triggersToolOf = (
  {
    burst,
    eventId,
  }: { readonly burst: Option.Option<Burst>; readonly eventId: string },
  services: OwnerMessageToolServices
) => ({
  [triggerToolName]: triggersTool(
    triggerToolServicesOf(services),
    burst,
    eventId
  ),
});
