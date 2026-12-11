import { DateTime, Duration, Effect, Option } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { Schedules } from "../schedule/schedules.ts";
import { sha256Hex } from "../sha256-hex.ts";
import type { RecurrenceRule } from "../time/recurrence-rule.ts";
import { serviceReadOf } from "../trigger/trigger-read.ts";
import type { TriggerRead } from "../trigger/trigger-read.ts";
import type { TriggerSources } from "../trigger/trigger-sources.ts";
import { ownWordsOrFail } from "../trigger/watch-drafts.ts";
import {
  frozenReadOf,
  isSameRead,
  mayReadNow,
} from "../trigger/watched-read.ts";
import type { ReadInput } from "../trigger/watched-read.ts";
import { encodeScriptManifest, frozenManifestOf } from "./script-manifest.ts";
import type { ManifestToolInput, ScriptManifest } from "./script-manifest.ts";
import { storedScriptDryRunOf } from "./stored-script-dry-run.ts";
import type { StoredScriptDryRunServices } from "./stored-script-dry-run.ts";
import type { ScheduleStart } from "./stored-script-rows.ts";
import { storedScriptToolName } from "./stored-script-values.ts";
import { isScheduled } from "./stored-scripts.ts";
import type {
  ScheduledStoredScript,
  StoredScript,
  StoredScripts,
} from "./stored-scripts.ts";

export const storedScriptNeedsOwnerWordsMessage =
  "Code did not set up a Stored Script, because no message of this request has words that the Owner wrote. Tell the Owner that you set up repeated work only when they ask for it in their own words. Nothing is set up.";

export const storedScriptControlNeedsOwnerWordsMessage =
  "Code did not change the Stored Script, because no message of this request has words that the Owner wrote. Tell the Owner that you change one only when they ask for it in their own words. Nothing changed.";

export const storedScriptNotSetUpMessage =
  "The Stored Script could not be set up or changed. Tell the Owner that you could not do it and that nothing changed.";

export const incompleteStoredScriptMessage =
  "set_up needs label, script, rhythm, and tools, and at most one of sources or read. Call it again with all of them.";

export const incompleteStoredScriptChangeMessage =
  "change needs storedScriptId and at least one of label, script, rhythm, sources, read, or tools that differs from now. Give at most one of sources or read.";

export const unknownStoredScriptMessage =
  "There is no Stored Script with this id. Call list and use a storedScriptId from it.";

export const stoppedStoredScriptMessage =
  "This Stored Script is stopped and cannot start again. Set up a new one when the Owner wants it.";

export interface StoredScriptToolServices
  extends Omit<RecordedToolServices, "eventId">, StoredScriptDryRunServices {
  readonly storedScripts: StoredScripts["Service"];
  readonly schedules: Schedules["Service"];
  readonly namedTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
  readonly behavior: StoredScriptDryRunServices["behavior"] &
    Pick<BehaviorConfig, "pendingApprovalExpiryMillis">;
}

export interface StoredScriptRequest {
  readonly label?: string | undefined;
  readonly script?: string | undefined;
  readonly rhythm?: RecurrenceRule | undefined;
  readonly sources?: TriggerSources | undefined;
  readonly read?: ReadInput | undefined;
  readonly tools?: readonly ManifestToolInput[] | undefined;
}

export interface StoredScriptTurn {
  readonly burst: Option.Option<Burst>;
  readonly eventId: string;
}

export interface StoredScriptDraft {
  readonly label: string;
  readonly start: ScheduleStart;
  readonly drafted: (
    access: OwnerSummaryAccess | undefined
  ) => Effect.Effect<ScheduledStoredScript, ToolFailed>;
}

const notSetUp = Effect.mapError((failure: unknown) =>
  failure instanceof ToolFailed
    ? failure
    : new ToolFailed({ message: storedScriptNotSetUpMessage })
);

const readsOneKind = ({ sources, read }: StoredScriptRequest) =>
  sources === undefined || read === undefined;

const draftIdOf = (
  eventId: string,
  storedScriptId: string,
  request: StoredScriptRequest
) =>
  sha256Hex(
    JSON.stringify([
      eventId,
      storedScriptId,
      request.label,
      request.script,
      request.rhythm,
      request.sources,
      request.read,
      request.tools,
    ])
  ).pipe(Effect.map((hash) => hash.slice(0, 32)));

const knownDraft = (script: ScheduledStoredScript): StoredScriptDraft => ({
  label: script.label,
  start: script.start,
  drafted: () => Effect.succeed(script),
});

interface TriedScript {
  readonly eventId: string;
  readonly script: string;
  readonly sources: TriggerSources;
  readonly read: TriggerRead | undefined;
  readonly approvedRead: TriggerRead | undefined;
  readonly manifest: ScriptManifest;
  readonly access: OwnerSummaryAccess | undefined;
}

const tryScript = Effect.fnUntraced(function* tryScript(
  services: StoredScriptToolServices,
  { access, read, approvedRead, ...dryRun }: TriedScript
) {
  if (access === undefined) {
    return yield* new ToolFailed({ message: storedScriptNotSetUpMessage });
  }
  if (
    read !== undefined &&
    !mayReadNow(services.mcp, { read, approved: approvedRead, access })
  ) {
    return {
      awaitsLook: true,
      dryRunIntents: 0,
      trustLevel: access.trustLevel,
    };
  }
  const result = yield* storedScriptDryRunOf(services, { ...dryRun, read });
  if (result._tag === "Failed") {
    return yield* new ToolFailed({
      message: `Nothing changed. ${result.message} Fix it and call ${storedScriptToolName} again.`,
    });
  }
  return {
    awaitsLook: false,
    dryRunIntents: result.intents,
    trustLevel: result.trustLevel,
  };
});

const dropStaleDrafts = Effect.fnUntraced(function* dropStaleDrafts({
  storedScripts,
  behavior,
}: StoredScriptToolServices) {
  yield* storedScripts.dropProposedBefore(
    DateTime.formatIso(
      DateTime.subtractDuration(
        yield* DateTime.now,
        Duration.millis(behavior.pendingApprovalExpiryMillis)
      )
    )
  );
});

const requestedReadOf = (
  services: StoredScriptToolServices,
  eventId: string,
  read: ReadInput | undefined
) =>
  read === undefined
    ? Effect.succeed(undefined)
    : frozenReadOf(services.mcp, eventId, read);

const storedOrFailed = (stored: Option.Option<StoredScript>) =>
  Option.match(Option.filter(stored, isScheduled), {
    onNone: () =>
      Effect.fail(new ToolFailed({ message: storedScriptNotSetUpMessage })),
    onSome: (script) => Effect.succeed(script),
  });

export const planSetUp = Effect.fnUntraced(function* planSetUp(
  services: StoredScriptToolServices,
  { burst, eventId }: StoredScriptTurn,
  request: StoredScriptRequest
) {
  const goal = yield* ownWordsOrFail(burst, storedScriptNeedsOwnerWordsMessage);
  const { label, script, rhythm, tools } = request;
  if (
    label === undefined ||
    script === undefined ||
    rhythm === undefined ||
    tools === undefined ||
    !readsOneKind(request)
  ) {
    return yield* new ToolFailed({ message: incompleteStoredScriptMessage });
  }
  const storedScriptId = `script-${yield* draftIdOf(eventId, "", request)}`;
  const known = Option.filter(
    yield* services.storedScripts.byId(storedScriptId),
    isScheduled
  );
  if (Option.isSome(known)) {
    return knownDraft(known.value);
  }
  const read = yield* requestedReadOf(services, eventId, request.read);
  const sources = read === undefined ? (request.sources ?? {}) : {};
  return {
    label: label.trim(),
    start: { _tag: "Schedule", rhythm },
    drafted: Effect.fnUntraced(function* draftSetUp(access) {
      const manifest = yield* frozenManifestOf(services.mcp, eventId, tools);
      const tried = yield* tryScript(services, {
        eventId,
        script,
        sources,
        read,
        approvedRead: undefined,
        manifest,
        access,
      });
      yield* dropStaleDrafts(services);
      yield* services.storedScripts.propose({
        storedScriptId,
        sourceEventId: eventId,
        trustLevel: tried.trustLevel,
        label: label.trim(),
        goal,
        script,
        sources,
        read,
        manifest,
        start: { _tag: "Schedule", rhythm },
        dryRunIntents: tried.dryRunIntents,
        awaitsLook: tried.awaitsLook,
      });
      return yield* storedOrFailed(
        yield* services.storedScripts.byId(storedScriptId)
      );
    }, notSetUp),
  } satisfies StoredScriptDraft;
});

interface ChangedRead {
  readonly sources: TriggerSources;
  readonly read: TriggerRead | undefined;
}

const changedReadOf = Effect.fnUntraced(function* changedReadOf(
  services: StoredScriptToolServices,
  eventId: string,
  {
    current,
    request,
  }: { current: ScheduledStoredScript; request: StoredScriptRequest }
) {
  if (!readsOneKind(request)) {
    return yield* new ToolFailed({
      message: incompleteStoredScriptChangeMessage,
    });
  }
  if (request.read !== undefined) {
    return {
      sources: {},
      read: yield* requestedReadOf(services, eventId, request.read),
    } satisfies ChangedRead;
  }
  if (request.sources !== undefined) {
    return { sources: request.sources, read: undefined } satisfies ChangedRead;
  }
  return {
    sources: current.sources,
    read: yield* requestedReadOf(
      services,
      eventId,
      serviceReadOf(current.read)
    ),
  } satisfies ChangedRead;
});

export const planChange = Effect.fnUntraced(function* planChange(
  services: StoredScriptToolServices,
  { burst, eventId }: StoredScriptTurn,
  {
    current,
    request,
  }: { current: ScheduledStoredScript; request: StoredScriptRequest }
) {
  const words = yield* ownWordsOrFail(
    burst,
    storedScriptControlNeedsOwnerWordsMessage
  );
  const proposalId = yield* draftIdOf(eventId, current.storedScriptId, request);
  const known = Option.filter(
    yield* services.storedScripts.versionOfProposal(proposalId),
    isScheduled
  );
  if (Option.isSome(known)) {
    return knownDraft(known.value);
  }
  const { sources, read } = yield* changedReadOf(services, eventId, {
    current,
    request,
  });
  const label = request.label?.trim() ?? current.label;
  const script = request.script ?? current.script;
  const rhythm = request.rhythm ?? current.start.rhythm;
  return {
    label,
    start: { _tag: "Schedule", rhythm },
    drafted: Effect.fnUntraced(function* draftChange(access) {
      const manifest =
        request.tools === undefined
          ? current.manifest
          : yield* frozenManifestOf(services.mcp, eventId, request.tools);
      const differs =
        label !== current.label ||
        script !== current.script ||
        JSON.stringify(rhythm) !== JSON.stringify(current.start.rhythm) ||
        JSON.stringify(sources) !== JSON.stringify(current.sources) ||
        !isSameRead(read, current.read) ||
        encodeScriptManifest(manifest) !==
          encodeScriptManifest(current.manifest);
      if (!differs) {
        return yield* new ToolFailed({
          message: incompleteStoredScriptChangeMessage,
        });
      }
      const tried = yield* tryScript(services, {
        eventId,
        script,
        sources,
        read,
        approvedRead: current.read,
        manifest,
        access,
      });
      yield* dropStaleDrafts(services);
      yield* services.storedScripts.proposeVersion({
        storedScriptId: current.storedScriptId,
        proposalId,
        label,
        goal: `${current.goal}\n${words}`,
        script,
        sources,
        read,
        manifest,
        start: { _tag: "Schedule", rhythm },
        dryRunIntents: tried.dryRunIntents,
        awaitsLook: tried.awaitsLook,
      });
      return yield* storedOrFailed(
        yield* services.storedScripts.versionOfProposal(proposalId)
      );
    }, notSetUp),
  } satisfies StoredScriptDraft;
});
