import { Context, DateTime, Effect, Schema } from "effect";

import { Journal } from "../journal/journal.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { profileLimitsOf } from "../profile/profile-limits.ts";
import { Profile } from "../profile/profile.ts";
import type { AppliedStyleChanges } from "../profile/profile.ts";
import type { StyleChange } from "../profile/style-change.ts";
import { ChangeUndos } from "../receipt/change-undos.ts";
import { startOfOwnerDay } from "../time/start-of-owner-day.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import { Redactor } from "../tracing/redactor.ts";
import { learnStyleToolName } from "./learn-style-tool-name.ts";
import { StyleLearningOutputSchema } from "./style-learning-output.ts";
import type {
  StyleLearningOutput,
  StyleNotSavedCause,
} from "./style-learning-output.ts";
import { styleWriterRequestOf } from "./style-writer-request-of-turn.ts";
import type { StyleTurn } from "./style-writer-request-of-turn.ts";
import { writeStyleChanges } from "./style-writer.ts";

export const styleNotSavedReasons: Readonly<
  Record<StyleNotSavedCause, string>
> = {
  daily_limit:
    "Nothing was saved: the daily limit of changes to the style rules is reached. Never say that you saved a rule.",
  model_failed:
    "Nothing was saved: the style writer did not answer. Never say that you saved a rule.",
  invalid_answer:
    "Nothing was saved: the answer of the style writer could not be read. Never say that you saved a rule.",
  timed_out:
    "Nothing was saved: the style writer did not answer in time. Never say that you saved a rule.",
  unknown_rule:
    "Nothing was saved: the style writer named a rule that does not exist. Never say that you saved a rule.",
  owner_rule:
    "Nothing was saved: a habit cannot replace a rule that the Owner stated. Never say that you saved a rule.",
  too_many_learned_rules:
    "Nothing was saved: the Profile already has as many Learned Style Rules as it can hold. The Owner can ask you to drop one. Never say that you saved a rule.",
  profile_full:
    "Nothing was saved: the Profile is full. The Owner can ask you to remove an entry. Never say that you saved a rule.",
};

export const styleAlreadyRanNote =
  "The style rules were already checked for these messages. The earlier result holds what changed.";

const isOutput = Schema.is(StyleLearningOutputSchema);

export type StyleProposal =
  | { readonly _tag: "WithoutRun"; readonly output: StyleLearningOutput }
  | { readonly _tag: "Proposed"; readonly changes: readonly StyleChange[] }
  | { readonly _tag: "Failed"; readonly cause: StyleNotSavedCause };

const notSaved = (
  readThrough: string,
  cause: StyleNotSavedCause
): StyleLearningOutput => ({
  status: "not_saved",
  readThrough,
  cause,
  reason: styleNotSavedReasons[cause],
});

const withoutRun = (output: StyleLearningOutput): StyleProposal => ({
  _tag: "WithoutRun",
  output,
});

export interface StyleRun extends StyleTurn {
  readonly eventId: string;
  readonly toolCallId: string;
  readonly earlierOutputs: readonly unknown[];
}

const startedRunWithinLimit = Effect.fnUntraced(
  function* startedRunWithinLimit({ eventId, behavior }: StyleRun) {
    const { database } = yield* AgentStorage;
    const journal = yield* Journal;
    const since = DateTime.formatIso(yield* startOfOwnerDay(behavior));
    return yield* database.transaction(() =>
      Effect.gen(function* startRunEffect() {
        const started = yield* journal.readNewestOfKind({
          kind: "StyleWriterStarted",
          since,
          limit: behavior.styleWriterMaxRunsPerDay,
        });
        if (started.length >= behavior.styleWriterMaxRunsPerDay) {
          return false;
        }
        yield* journal.append({ _tag: "StyleWriterStarted", eventId });
        return true;
      })
    );
  }
);

const proposeStyleChanges = Effect.fnUntraced(function* proposeStyleChanges(
  run: StyleRun
) {
  const readThrough = run.newestEventId;
  const alreadyRan = run.earlierOutputs.some(
    (output) => isOutput(output) && output.readThrough === readThrough
  );
  if (alreadyRan) {
    return withoutRun({
      status: "already_ran",
      readThrough,
      note: styleAlreadyRanNote,
    });
  }
  const request = yield* styleWriterRequestOf(run);
  if (request.ownerMessages.length === 0) {
    return withoutRun({ status: "no_change", readThrough });
  }
  if (!(yield* startedRunWithinLimit(run))) {
    return withoutRun(notSaved(readThrough, "daily_limit"));
  }
  return yield* writeStyleChanges({ ...run, request }).pipe(
    Effect.map(({ changes }): StyleProposal => ({
      _tag: "Proposed",
      changes,
    })),
    Effect.catchTag("StyleWriterFailed", ({ failure }) =>
      Effect.succeed<StyleProposal>({ _tag: "Failed", cause: failure })
    )
  );
});

const idsOf = (entries: readonly { readonly entryId: string }[]) =>
  new Set(entries.map(({ entryId }) => entryId));

const recordStyleRulesUndo = Effect.fnUntraced(function* recordStyleRulesUndo(
  { eventId, toolCallId }: StyleRun,
  { styleRulesBefore, styleRulesAfter }: AppliedStyleChanges
) {
  const idsBefore = idsOf(styleRulesBefore);
  const idsAfter = idsOf(styleRulesAfter);
  const removedAgain = [...idsAfter].filter((id) => !idsBefore.has(id));
  const putBack = styleRulesBefore
    .filter(({ entryId }) => !idsAfter.has(entryId))
    .map(({ entryId, source, text, addedAt }) => ({
      entryId,
      source,
      text,
      addedAt,
    }));
  if (removedAgain.length === 0 && putBack.length === 0) {
    return;
  }
  const undos = yield* ChangeUndos;
  yield* undos
    .record({
      eventId,
      toolCallId,
      inverse: {
        _tag: "RestoreStyleRules",
        removedAgain,
        putBack,
        styleRuleIdsAfter: [...idsAfter],
      },
    })
    .pipe(Effect.orDie);
});

const applyStyleProposal = Effect.fnUntraced(function* applyStyleProposal(
  run: StyleRun,
  proposal: StyleProposal
) {
  const { eventId, newestEventId, behavior } = run;
  if (proposal._tag === "WithoutRun") {
    return proposal.output;
  }
  if (proposal._tag === "Failed") {
    return notSaved(newestEventId, proposal.cause);
  }
  const profile = yield* Profile;
  return yield* profile
    .applyStyleChanges({
      changes: proposal.changes,
      eventId,
      limits: profileLimitsOf(behavior),
    })
    .pipe(
      Effect.tap((applied) => recordStyleRulesUndo(run, applied)),
      Effect.map(({ changes }): StyleLearningOutput =>
        changes.length === 0
          ? { status: "no_change", readThrough: newestEventId }
          : { status: "saved", readThrough: newestEventId, changes }
      ),
      Effect.catchTag("StyleChangesRefused", ({ refusal }) =>
        Effect.succeed(notSaved(newestEventId, refusal))
      )
    );
});

const recordStyleRunMetric = Effect.fnUntraced(function* recordStyleRunMetric(
  { eventId }: StyleRun,
  output: StyleLearningOutput
) {
  if (output.status === "already_ran") {
    return;
  }
  const { ownerId } = yield* Journal;
  const metrics = yield* OperatorMetrics;
  yield* metrics.record({
    kind: "style_writer_run",
    ownerId,
    eventId,
    result: output.status === "not_saved" ? output.cause : output.status,
    tool: learnStyleToolName,
    connection: "",
  });
});

const styleLearningContext = Effect.gen(function* styleLearningContextEffect() {
  return Context.empty().pipe(
    Context.add(AgentStorage, yield* AgentStorage),
    Context.add(ChangeUndos, yield* ChangeUndos),
    Context.add(Conversation, yield* Conversation),
    Context.add(Inbox, yield* Inbox),
    Context.add(Journal, yield* Journal),
    Context.add(McpConnections, yield* McpConnections),
    Context.add(ModelGateway, yield* ModelGateway),
    Context.add(OperatorMetrics, yield* OperatorMetrics),
    Context.add(OwnerPreferences, yield* OwnerPreferences),
    Context.add(Profile, yield* Profile),
    Context.add(Redactor, yield* Redactor)
  );
});

export const styleLearning = Effect.gen(function* styleLearningEffect() {
  const context = yield* styleLearningContext;
  return {
    propose: (run: StyleRun) =>
      proposeStyleChanges(run).pipe(Effect.provideContext(context)),
    apply: (run: StyleRun, proposal: StyleProposal) =>
      applyStyleProposal(run, proposal).pipe(Effect.provideContext(context)),
    meter: (run: StyleRun, output: StyleLearningOutput) =>
      recordStyleRunMetric(run, output).pipe(Effect.provideContext(context)),
  };
});

export type StyleLearning = Effect.Success<typeof styleLearning>;
