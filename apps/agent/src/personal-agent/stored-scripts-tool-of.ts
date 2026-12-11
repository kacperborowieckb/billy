import { Effect } from "effect";
import type { Option } from "effect";

import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { storedScriptToolName } from "../stored-script/stored-script-values.ts";
import { storedScriptsTool } from "../stored-script/stored-scripts-tool.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { Burst } from "./burst.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";
import { triggerToolServicesOf } from "./triggers-tool-of.ts";

export const storedScriptToolServicesOf = (
  services: OwnerMessageToolServices
) => ({
  ...triggerToolServicesOf(services),
  storedScripts: services.storedScripts,
  schedules: services.schedules,
  namedTimeZone: ownerTimeZone(services.behavior).pipe(
    Effect.provideService(OwnerPreferences, services.preferences),
    Effect.orDie
  ),
});

export const storedScriptsToolOf = (
  {
    burst,
    eventId,
  }: { readonly burst: Option.Option<Burst>; readonly eventId: string },
  services: OwnerMessageToolServices
) => ({
  [storedScriptToolName]: storedScriptsTool(
    storedScriptToolServicesOf(services),
    burst,
    eventId
  ),
});
