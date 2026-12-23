import { Effect } from "effect";

import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";
import { triggerToolServicesOf } from "./trigger-tool-services-of.ts";

export const storedScriptToolServicesOf = (
  services: OwnerMessageToolServices
) => ({
  ...triggerToolServicesOf(services),
  schedules: services.schedules,
  namedTimeZone: ownerTimeZone(services.behavior).pipe(
    Effect.provideService(OwnerPreferences, services.preferences),
    Effect.orDie
  ),
});
