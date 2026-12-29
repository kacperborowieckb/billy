import { DateTime, Effect, Option } from "effect";

import { grantReviewOf } from "../approval/grant-review.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import { turnTrustGiven } from "../approval/turn-trust.ts";
import { unaskedChangesOf } from "../approval/unasked-changes.ts";
import { onceForEachCall } from "../background-job/job-card-asking.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { runIntents } from "../code-mode/script-intents.ts";
import type { Intent } from "../code-mode/script-runner.ts";
import type { FrozenSources } from "../code-mode/script-sources.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { callRunnerOf } from "../model-gateway/call-runner.ts";
import type { NestedCalls } from "../model-gateway/call-runner.ts";
import { alwaysAskReview } from "../model-gateway/tool-approval.ts";
import { agentToolServices } from "../personal-agent/agent-tool-services.ts";
import { ownerAskingOf } from "../personal-agent/approval-step.ts";
import { mcpToolServicesOf } from "../personal-agent/mcp-tool-services-of.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import { everyTool, toolsOfRun } from "../run-tools/tools-of-run.ts";
import { currentToolNameOf } from "../settings/earlier-setting-calls.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { manifestFrozenVersion } from "./script-manifest.ts";
import type { ScriptManifest } from "./script-manifest.ts";
import type { StoredScriptRunFailure } from "./stored-script-text.ts";

export const runServicesOf = Effect.fnUntraced(function* runServicesOf(
  behavior: BehaviorConfig
) {
  const services = { ...(yield* agentToolServices), behavior };
  return { services, mcp: mcpToolServicesOf(services) };
});

export type RunServices = Effect.Success<ReturnType<typeof runServicesOf>>;

export const boundContextOf = Effect.fnUntraced(function* boundContextOf(
  behavior: BehaviorConfig
) {
  return {
    zone: yield* ownerTimeZone(behavior).pipe(Effect.orDie),
    now: yield* DateTime.now,
  };
});

export interface StoredIntentRun {
  readonly behavior: BehaviorConfig;
  readonly eventId: string;
  readonly frozen: FrozenSources;
  readonly manifest: ScriptManifest;
  readonly sourceConnections: readonly string[];
}

export const runStoredIntents = Effect.fnUntraced(function* runStoredIntents(
  { services }: RunServices,
  { behavior, eventId, frozen, manifest, sourceConnections }: StoredIntentRun,
  intents: readonly Intent[]
) {
  const tools = toolsOfRun({
    facts: runFacts.storedScript,
    eventId,
    services,
    burst: Option.none(),
    answeredBurst: Option.none(),
  });
  const trust = turnTrustGiven(
    {
      trustLevel: frozen.trustLevel,
      historyTrustLevel: frozen.trustLevel,
      requestSourceConnections: sourceConnections,
      inputs: [],
      turnContext: "",
      gotUntrustedFileText: frozen.readUntrustedFileText,
    },
    []
  );
  const drafts: DraftApproval[] = [];
  const draftingContext =
    yield* Effect.context<
      Effect.Services<ReturnType<ReturnType<typeof ownerAskingOf>>>
    >();
  const askingOwner = ownerAskingOf({
    asking: {
      _tag: "AskOwner",
      expiryMillis: behavior.jobCardExpiryMillis,
      maxProposals: behavior.maxProposalsPerRun,
    },
    turnEventId: eventId,
    trust,
    tools,
    drafts,
  });
  const runner = callRunnerOf({
    tools,
    turnGate: {
      trust,
      approvalMode: "AskOwner",
      runWithoutOwnerWords: true,
      frozenVersion: manifestFrozenVersion(
        manifest,
        yield* boundContextOf(behavior)
      ),
      callReview: {
        ...alwaysAskReview,
        ...(yield* unaskedChangesOf(eventId, behavior)).review,
        ...(yield* grantReviewOf(eventId)),
      },
      askOwner: onceForEachCall((call) =>
        askingOwner(call).pipe(Effect.provide(draftingContext), Effect.orDie)
      ),
    },
  });
  const nestedCalls: NestedCalls = {
    holds: (toolName) => toolName === callMcpToolToolName,
    run: runner.run,
    runRead: runner.runRead,
    readResult: (result) => trust.readToolResults([result]),
    deadlineAtMillis: undefined,
  };
  const ran = yield* runIntents(
    { eventId, progress: services.progress, redactor: services.redactor },
    { scriptCallId: `${eventId}-script`, modelStepKey: 0, nestedCalls },
    intents
  );
  return { ran, drafts, tools, trustLevel: trust.current() };
});

export const asksForGoneTool = (intents: readonly Intent[]) =>
  intents.some(
    ({ tool }) =>
      !everyTool.some(({ name }) => name === currentToolNameOf(tool))
  );

export const failureOfIntents = (
  results: readonly { readonly outcome: string }[]
): StoredScriptRunFailure | undefined => {
  if (results.some(({ outcome }) => outcome === "refused")) {
    return "intent_refused";
  }
  return results.some(({ outcome }) => outcome === "failed")
    ? "intent_failed"
    : undefined;
};
