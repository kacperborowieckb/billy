import { DateTime, Duration, Effect, Option, Schema } from "effect";

import type { PendingApprovals } from "../approval/pending-approvals.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool, OwnerApproval } from "../model-gateway/agent-tool.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { changing } from "../receipt/tool-change.ts";
import { recurrenceText } from "../time/local-time-text.ts";
import {
  storedScriptCardOf,
  storedScriptSummaryOf,
} from "./stored-script-card.ts";
import type { CardedStoredScript } from "./stored-script-card.ts";
import type { StoredScriptToolServices } from "./stored-script-drafts.ts";
import { storedScriptDryRunOf } from "./stored-script-dry-run.ts";
import { startVersion } from "./stored-script-lifecycle.ts";
import {
  lookForStoredScriptToolName,
  startStoredScriptToolName,
} from "./stored-script-values.ts";
import { isScheduled } from "./stored-scripts.ts";
import type { ScheduledStoredScript } from "./stored-scripts.ts";

const StoredScriptCardInput = Schema.Struct({
  storedScriptId: Schema.String,
  version: Schema.Number,
  replaces: Schema.Number,
});

type StoredScriptCardCall = typeof StoredScriptCardInput.Type;

export const StoredScriptCardOutputSchema = Schema.Struct({
  line: Schema.String,
});

type StoredScriptCardOutput = typeof StoredScriptCardOutputSchema.Type;

export const storedScriptNotStartedText =
  "I could not set up or change that Stored Script, so nothing changed. Ask me again to retry.";

export interface StoredScriptCardToolServices extends StoredScriptToolServices {
  readonly database: AgentStorage["Service"]["database"];
  readonly draftCard: PendingApprovals["Service"]["draft"];
}

interface CardedVersion {
  readonly current: ScheduledStoredScript;
  readonly next: ScheduledStoredScript;
  readonly isChange: boolean;
}

const cardedVersionOf = Effect.fnUntraced(function* cardedVersionOf(
  { storedScripts }: StoredScriptCardToolServices,
  { storedScriptId, version, replaces }: StoredScriptCardCall
) {
  const current = Option.filter(
    yield* storedScripts.byId(storedScriptId),
    isScheduled
  );
  const next = Option.filter(
    yield* storedScripts.byVersion(storedScriptId, version),
    isScheduled
  );
  if (
    Option.isNone(current) ||
    Option.isNone(next) ||
    current.value.state === "stopped"
  ) {
    return Option.none<CardedVersion>();
  }
  const isChange = current.value.state !== "proposed";
  return isChange && current.value.version !== replaces
    ? Option.none<CardedVersion>()
    : Option.some<CardedVersion>({
        current: current.value,
        next: next.value,
        isChange,
      });
});

const cardServicesOf = ({ mcp, condition }: StoredScriptCardToolServices) => ({
  catalog: mcp.catalog,
  routines: condition.stores.routines,
});

const draftStartCard = Effect.fnUntraced(function* draftStartCard(
  services: StoredScriptCardToolServices,
  { current, next, isChange }: CardedVersion,
  { questionTurn }: OwnerApproval
) {
  const { redactor } = services;
  const carded: CardedStoredScript = isChange
    ? { kind: "change", current, next }
    : { kind: "set_up", next };
  const card = yield* storedScriptCardOf(cardServicesOf(services), carded);
  yield* services.draftCard({
    turnEventId: questionTurn.turnEventId,
    toolCallId: `look:${next.storedScriptId}:${next.version}`,
    toolName: startStoredScriptToolName,
    frozenInput: card.runs?.input,
    summary: redactor.redact(storedScriptSummaryOf(next)),
    ownerSummary: redactor.redact(card.line),
    ownerDetails: redactor.redact(card.details),
    answerLabels: card.answerLabels,
    callClass: "AlwaysAsk",
    trustLevel: questionTurn.trustLevel,
    expiresAt: DateTime.addDuration(
      yield* DateTime.now,
      Duration.millis(services.behavior.pendingApprovalExpiryMillis)
    ),
  });
});

const lookFailedText = (isChange: boolean, reason: string) =>
  `I looked, but ${reason} So ${isChange ? "the Stored Script did not change" : "I did not set up the Stored Script"}. Ask me again to retry.`;

const look = Effect.fnUntraced(function* look(
  services: StoredScriptCardToolServices,
  call: StoredScriptCardCall,
  ownerApproval: OwnerApproval
) {
  const carded = yield* cardedVersionOf(services, call);
  if (Option.isNone(carded) || !carded.value.next.awaitsLook) {
    return { line: storedScriptNotStartedText };
  }
  const { next, isChange } = carded.value;
  const result = yield* storedScriptDryRunOf(services, {
    eventId: ownerApproval.questionTurn.turnEventId,
    script: next.script,
    sources: next.sources,
    read: next.read,
    manifest: next.manifest,
  });
  if (result._tag === "Failed") {
    yield* isChange
      ? services.storedScripts.dropVersion(next.storedScriptId, next.version)
      : services.storedScripts.discard(next.storedScriptId);
    return {
      line: lookFailedText(isChange, "the Script did not work on your data."),
    };
  }
  yield* services.database.transaction(() =>
    Effect.gen(function* cardEffect() {
      yield* services.storedScripts.completeLook(
        next.storedScriptId,
        next.version,
        result.intents
      );
      const looked = yield* cardedVersionOf(services, call);
      if (Option.isSome(looked)) {
        yield* draftStartCard(services, looked.value, ownerApproval);
      }
    })
  );
  return {
    line: `I looked. Tap ${isChange ? "Change" : "Start"} on the card.`,
  };
});

const start = Effect.fnUntraced(function* start(
  services: StoredScriptCardToolServices,
  call: StoredScriptCardCall,
  { questionTurn }: OwnerApproval
) {
  const carded = yield* cardedVersionOf(services, call);
  if (Option.isNone(carded) || carded.value.next.awaitsLook) {
    return { line: storedScriptNotStartedText };
  }
  const { current, next } = carded.value;
  const started = yield* services.database.transaction(() =>
    startVersion(services, {
      current,
      next,
      trustLevel: questionTurn.trustLevel,
      eventId: questionTurn.turnEventId,
    })
  );
  return started
    ? {
        line: `The Stored Script "${next.label}" runs ${recurrenceText(next.start.rhythm)} now.`,
      }
    : { line: storedScriptNotStartedText };
});

interface CardTool {
  readonly name: string;
  readonly summary: string;
  readonly callsAService: boolean;
  readonly work: (
    services: StoredScriptCardToolServices,
    call: StoredScriptCardCall,
    ownerApproval: OwnerApproval
  ) => Effect.Effect<StoredScriptCardOutput, unknown>;
}

const cardTool = (
  services: StoredScriptCardToolServices,
  eventId: string,
  { name, summary, callsAService, work }: CardTool
): AgentTool =>
  recordedTool<StoredScriptCardCall, StoredScriptCardOutput, unknown>(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name,
      description: summary,
      inputSchema: StoredScriptCardInput,
      callClass: "AlwaysAsk",
      decidingValues: () => Effect.succeed([]),
      change: () => changing("new Stored Script"),
      resolve: (input) => Effect.succeed(input),
      approvalSummary: () => summary,
      ...(callsAService ? { hasExternalEffect: true as const } : {}),
      failureMessage: storedScriptNotStartedText,
      work: (call, { ownerApproval }) =>
        ownerApproval === undefined
          ? Effect.fail(new ToolFailed({ message: storedScriptNotStartedText }))
          : work(services, call, ownerApproval),
    }
  );

export const lookForStoredScriptTool = (
  services: StoredScriptCardToolServices,
  eventId: string
) =>
  cardTool(services, eventId, {
    name: lookForStoredScriptToolName,
    summary: "Look at the data to set up a Stored Script",
    callsAService: true,
    work: look,
  });

export const startStoredScriptTool = (
  services: StoredScriptCardToolServices,
  eventId: string
) =>
  cardTool(services, eventId, {
    name: startStoredScriptToolName,
    summary: "Start a Stored Script",
    callsAService: false,
    work: start,
  });
