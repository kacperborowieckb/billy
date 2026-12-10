import { Effect } from "effect";

import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";

export const mcpToolServicesOf = ({
  mcp,
  journal,
  progress,
  redactor,
  behavior,
  preferences,
  undos,
  outbox,
}: Pick<
  OwnerMessageToolServices,
  | "behavior"
  | "journal"
  | "mcp"
  | "outbox"
  | "preferences"
  | "progress"
  | "redactor"
  | "undos"
>): McpToolServices => ({
  ...mcp,
  recordUndo: undos.record,
  queueSend: outbox.queue,
  ownerTimeZone: ownerTimeZone(behavior).pipe(
    Effect.provideService(OwnerPreferences, preferences),
    Effect.orDie
  ),
  journal,
  progress,
  redactor,
  behavior,
});
