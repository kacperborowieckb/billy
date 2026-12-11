import { Effect } from "effect";

import type { ScriptReadSink } from "../model-gateway/script-read.ts";
import type { FailedOutcome } from "./mcp-call-result.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import { scriptReadOfOutcome } from "./mcp-script-read.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

const signInReasons: ReadonlySet<FailedOutcome["reason"]> = new Set([
  "needs_sign_in",
  "insufficient_scope",
]);

export const requestReconnect = (
  services: McpToolServices,
  eventId: string,
  catalogId: string
) => services.requestConnect(eventId, catalogId).pipe(Effect.orDie);

export interface CalledOutcome {
  readonly eventId: string;
  readonly catalogId: string;
  readonly outcome: McpCallOutcome;
  readonly scriptRead: ScriptReadSink | undefined;
}

export const reportedOutcome = (
  services: McpToolServices,
  { eventId, catalogId, outcome, scriptRead }: CalledOutcome
) => {
  if (scriptRead !== undefined) {
    scriptRead.keep(scriptReadOfOutcome(outcome));
    return Effect.void;
  }
  return outcome._tag === "Failed" && signInReasons.has(outcome.reason)
    ? requestReconnect(services, eventId, catalogId)
    : Effect.void;
};
