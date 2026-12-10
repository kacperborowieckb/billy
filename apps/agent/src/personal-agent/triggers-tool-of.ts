import { Effect } from "effect";
import type { Option } from "effect";

import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { triggerToolName } from "../trigger/trigger-values.ts";
import { triggersTool } from "../trigger/triggers-tool.ts";
import type { Burst } from "./burst.ts";
import type { OwnerMessageToolServices } from "./owner-message-tools.ts";

export const triggersToolOf = (
  {
    burst,
    eventId,
  }: { readonly burst: Option.Option<Burst>; readonly eventId: string },
  {
    triggers,
    scriptRuns,
    routines,
    notes,
    files,
    journal,
    preferences,
    behavior,
    progress,
    redactor,
  }: OwnerMessageToolServices
) => ({
  [triggerToolName]: triggersTool(
    {
      triggers,
      condition: {
        stores: { routines, notes, files, journal },
        runner: scriptRuns.runner,
        limits: behavior,
        timeZone: ownerTimeZone(behavior).pipe(
          Effect.provideService(OwnerPreferences, preferences),
          Effect.orDie
        ),
      },
      behavior,
      recordRunUsage: scriptRuns.recordRunUsage,
      recordRunReads: scriptRuns.recordRunReads,
      progress,
      redactor,
    },
    burst,
    eventId
  ),
});
