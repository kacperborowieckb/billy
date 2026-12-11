import { Effect } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { proposeFireAction } from "../stored-script/fire-action.ts";
import type { FireActionScript } from "../stored-script/fire-action.ts";
import { encodeScriptManifest } from "../stored-script/script-manifest.ts";
import { dryRunFailureOf, dryRunOf } from "./trigger-dry-run.ts";
import type { TriggerRead } from "./trigger-read.ts";
import type { TriggerSources } from "./trigger-sources.ts";
import { triggerToolName } from "./trigger-values.ts";
import type { TriggerToolServices } from "./watch-drafts.ts";
import { triggerNotSetUpMessage } from "./watch-messages.ts";
import { mayReadNow } from "./watched-read.ts";

interface TriedWatch {
  readonly eventId: string;
  readonly script: string;
  readonly sources: TriggerSources;
  readonly read: TriggerRead | undefined;
  readonly approvedRead: TriggerRead | undefined;
  readonly access: OwnerSummaryAccess | undefined;
}

export const tryWatch = Effect.fnUntraced(function* tryWatch(
  services: TriggerToolServices,
  { eventId, script, sources, read, approvedRead, access }: TriedWatch
) {
  if (access === undefined) {
    return yield* new ToolFailed({ message: triggerNotSetUpMessage });
  }
  if (
    read !== undefined &&
    !mayReadNow(services.mcp, { read, approved: approvedRead, access })
  ) {
    return {
      awaitsLook: true,
      dryRunMatches: [],
      trustLevel: access.trustLevel,
      readUntrustedFileText: false,
    };
  }
  const result = yield* dryRunOf(services, { eventId, script, sources, read });
  if (result._tag !== "Matched") {
    return yield* new ToolFailed({
      message: `Nothing changed. ${dryRunFailureOf(result)} Fix it and call ${triggerToolName} again.`,
    });
  }
  return {
    awaitsLook: false,
    dryRunMatches: result.matches,
    trustLevel: result.frozen.trustLevel,
    readUntrustedFileText: result.frozen.readUntrustedFileText,
  };
});

type TriedWatchResult = Effect.Success<ReturnType<typeof tryWatch>>;

interface ActedWatch {
  readonly eventId: string;
  readonly triggerId: string;
  readonly proposalId: string;
  readonly label: string;
  readonly goal: string;
  readonly action: FireActionScript | undefined;
  readonly tried: TriedWatchResult;
}

export const fireActionOf = (
  services: TriggerToolServices,
  { action, tried, ...acted }: ActedWatch
) =>
  action === undefined
    ? Effect.succeed(undefined)
    : proposeFireAction(services, {
        ...acted,
        action,
        trustLevel: tried.trustLevel,
        checked: tried.awaitsLook
          ? undefined
          : {
              matches: tried.dryRunMatches,
              trustLevel: tried.trustLevel,
              readUntrustedFileText: tried.readUntrustedFileText,
            },
      });

export const isSameAction = (
  first: FireActionScript | undefined,
  second: FireActionScript | undefined
) =>
  first === undefined || second === undefined
    ? first === second
    : first.script === second.script &&
      encodeScriptManifest(first.manifest) ===
        encodeScriptManifest(second.manifest);
