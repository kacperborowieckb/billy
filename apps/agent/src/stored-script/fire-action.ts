import { Effect, Option } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { TriggerMatch } from "../trigger/trigger-matches.ts";
import type { FireAction } from "../trigger/trigger-rows.ts";
import { triggerToolName } from "../trigger/trigger-values.ts";
import { frozenManifestOf } from "./script-manifest.ts";
import type { ManifestToolInput, ScriptManifest } from "./script-manifest.ts";
import { dryRunOverInput } from "./stored-script-dry-run.ts";
import type { StoredScriptDryRunServices } from "./stored-script-dry-run.ts";
import type { StoredScript, StoredScripts } from "./stored-scripts.ts";

export interface FireActionRequest {
  readonly script: string;
  readonly tools: readonly ManifestToolInput[];
}

export interface FireActionScript {
  readonly script: string;
  readonly manifest: ScriptManifest;
}

export interface FireActionServices extends StoredScriptDryRunServices {
  readonly storedScripts: StoredScripts["Service"];
}

export interface CheckedMatches {
  readonly matches: readonly TriggerMatch[];
  readonly trustLevel: TrustLevel;
  readonly readUntrustedFileText: boolean;
}

interface FireActionDryRun {
  readonly eventId: string;
  readonly action: FireActionScript;
  readonly checked: CheckedMatches | undefined;
}

export interface DraftedFireAction extends FireActionDryRun {
  readonly triggerId: string;
  readonly proposalId: string;
  readonly label: string;
  readonly goal: string;
  readonly trustLevel: TrustLevel;
}

export const fireActionScriptIdOf = (triggerId: string) =>
  `${triggerId}-script`;

export const frozenFireActionOf = (
  services: FireActionServices,
  eventId: string,
  { script, tools }: FireActionRequest
) =>
  frozenManifestOf(services.mcp, eventId, tools).pipe(
    Effect.map((manifest) => ({ script, manifest }) satisfies FireActionScript)
  );

export const currentFireActionOf = Effect.fnUntraced(
  function* currentFireActionOf(
    { storedScripts }: FireActionServices,
    fireAction: FireAction | undefined
  ) {
    if (fireAction === undefined) {
      return;
    }
    const script = yield* storedScripts.byVersion(
      fireAction.storedScriptId,
      fireAction.storedScriptVersion
    );
    return Option.isSome(script)
      ? ({
          script: script.value.script,
          manifest: script.value.manifest,
        } satisfies FireActionScript)
      : undefined;
  }
);

const fireActionFailed = (message: string) =>
  new ToolFailed({
    message: `Nothing changed. On what the check finds now, the act script did not work: ${message} Fix it and call ${triggerToolName} again.`,
  });

const dryRunOf = Effect.fnUntraced(function* dryRunOf(
  services: FireActionServices,
  { eventId, action, checked }: FireActionDryRun
) {
  const [match] = checked?.matches ?? [];
  if (checked === undefined || match === undefined) {
    return { _tag: "Ran", intents: 0, trustLevel: "owner" } as const;
  }
  return yield* dryRunOverInput(
    services,
    { eventId, ...action },
    {
      _tag: "Fire",
      match,
      trustLevel: checked.trustLevel,
      readUntrustedFileText: checked.readUntrustedFileText,
    }
  );
});

const dryRunIntentsOf = (
  services: FireActionServices,
  dryRun: FireActionDryRun
) =>
  dryRunOf(services, dryRun).pipe(
    Effect.flatMap((result) =>
      result._tag === "Ran"
        ? Effect.succeed(result.intents)
        : Effect.fail(fireActionFailed(result.message))
    )
  );

const versionOf = (script: Option.Option<StoredScript>) =>
  Option.isSome(script)
    ? Effect.succeed(script.value.version)
    : Effect.fail(
        new ToolFailed({ message: "The act script could not be stored." })
      );

export const proposeFireAction = Effect.fnUntraced(function* proposeFireAction(
  services: FireActionServices,
  drafted: DraftedFireAction
) {
  const { storedScripts } = services;
  const storedScriptId = fireActionScriptIdOf(drafted.triggerId);
  const version = {
    label: drafted.label,
    goal: drafted.goal,
    script: drafted.action.script,
    sources: {},
    read: undefined,
    manifest: drafted.action.manifest,
    start: { _tag: "TriggerFire", triggerId: drafted.triggerId },
    dryRunIntents: yield* dryRunIntentsOf(services, drafted),
    awaitsLook: drafted.checked === undefined,
  } as const;
  const known = yield* storedScripts.byId(storedScriptId);
  if (Option.isNone(known)) {
    yield* storedScripts.propose({
      ...version,
      storedScriptId,
      sourceEventId: drafted.eventId,
      trustLevel: drafted.trustLevel,
    });
    return {
      storedScriptId,
      storedScriptVersion: yield* versionOf(
        yield* storedScripts.byId(storedScriptId)
      ),
    } satisfies FireAction;
  }
  yield* storedScripts.proposeVersion({
    ...version,
    storedScriptId,
    proposalId: drafted.proposalId,
  });
  return {
    storedScriptId,
    storedScriptVersion: yield* versionOf(
      yield* storedScripts.versionOfProposal(drafted.proposalId)
    ),
  } satisfies FireAction;
});

export const lookedFireActionIntents = Effect.fnUntraced(
  function* lookedFireActionIntents(
    services: FireActionServices,
    fireAction: FireAction | undefined,
    looked: Omit<FireActionDryRun, "action">
  ) {
    const action = yield* currentFireActionOf(services, fireAction);
    return action === undefined
      ? undefined
      : yield* dryRunOf(services, { ...looked, action });
  }
);

export const completeFireActionLook = (
  { storedScripts }: Pick<FireActionServices, "storedScripts">,
  fireAction: FireAction | undefined,
  dryRun: { readonly intents: number } | undefined
) =>
  fireAction === undefined || dryRun === undefined
    ? Effect.void
    : storedScripts.completeLook(
        fireAction.storedScriptId,
        fireAction.storedScriptVersion,
        dryRun.intents
      );

export const dropFireActionDraft = (
  { storedScripts }: Pick<FireActionServices, "storedScripts">,
  fireAction: FireAction | undefined,
  { isChange }: { readonly isChange: boolean }
) => {
  if (fireAction === undefined) {
    return Effect.void;
  }
  return isChange
    ? storedScripts.dropVersion(
        fireAction.storedScriptId,
        fireAction.storedScriptVersion
      )
    : storedScripts.discard(fireAction.storedScriptId);
};

export const startFireAction = Effect.fnUntraced(function* startFireAction(
  { storedScripts }: Pick<FireActionServices, "storedScripts">,
  fireAction: FireAction | undefined,
  approvedTrustLevel: TrustLevel
) {
  if (fireAction === undefined) {
    return;
  }
  const current = yield* storedScripts.byId(fireAction.storedScriptId);
  if (Option.isNone(current)) {
    return;
  }
  yield* storedScripts.startForTrigger(fireAction, {
    trustLevel:
      current.value.state === "proposed"
        ? approvedTrustLevel
        : leastTrusted([current.value.trustLevel, approvedTrustLevel]),
  });
});
