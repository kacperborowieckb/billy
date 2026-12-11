import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  lt,
  max,
  sql,
} from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { FireAction } from "../trigger/trigger-rows.ts";
import {
  encodeRecordIds,
  storedScriptOf,
  versionColumnsOf,
} from "./stored-script-rows.ts";
import type {
  ProposedStoredScript,
  ProposedStoredScriptVersion,
  StartedRun,
  StoredScript,
} from "./stored-script-rows.ts";
import {
  storedScriptRuns,
  storedScripts,
  storedScriptVersions,
} from "./stored-script-schema.ts";
import type {
  StoredScriptRunState,
  StoredScriptState,
} from "./stored-script-values.ts";

export type {
  ScheduledStoredScript,
  StoredScript,
} from "./stored-script-rows.ts";

export { isScheduled } from "./stored-script-rows.ts";

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

const firstOf = (rows: readonly Parameters<typeof storedScriptOf>[0][]) =>
  Option.fromNullishOr(rows[0]).pipe(Option.map(storedScriptOf));

const versionIs = (storedScriptId: string, version: number) =>
  and(
    eq(storedScriptVersions.storedScriptId, storedScriptId),
    eq(storedScriptVersions.version, version)
  );

const changedRows = <A>(rows: readonly A[]) => rows.length > 0;

const makeStoredScripts = (ownerId: OwnerId) =>
  Effect.gen(function* makeStoredScriptsEffect() {
    const { database } = yield* AgentStorage;

    const selectJoined = (versionOn: ReturnType<typeof eq>) =>
      database
        .select({ scriptRow: storedScripts, versionRow: storedScriptVersions })
        .from(storedScripts)
        .innerJoin(
          storedScriptVersions,
          and(
            eq(
              storedScriptVersions.storedScriptId,
              storedScripts.storedScriptId
            ),
            versionOn
          )
        );

    const currentVersion = eq(
      storedScriptVersions.version,
      storedScripts.version
    );

    const byId = (storedScriptId: string) =>
      selectJoined(currentVersion)
        .where(eq(storedScripts.storedScriptId, storedScriptId))
        .pipe(Effect.map(firstOf));

    const byVersion = (storedScriptId: string, version: number) =>
      selectJoined(eq(storedScriptVersions.version, version))
        .where(eq(storedScripts.storedScriptId, storedScriptId))
        .pipe(Effect.map(firstOf));

    const versionOfProposal = (proposalId: string) =>
      selectJoined(eq(storedScriptVersions.proposalId, proposalId)).pipe(
        Effect.map(firstOf)
      );

    const listIn = (states: readonly StoredScriptState[]) =>
      selectJoined(currentVersion)
        .where(inArray(storedScripts.state, [...states]))
        .orderBy(
          asc(storedScripts.createdAt),
          asc(storedScripts.storedScriptId)
        )
        .pipe(Effect.map((rows) => rows.map(storedScriptOf)));

    const propose = Effect.fnUntraced(function* propose(
      proposed: ProposedStoredScript
    ) {
      const now = yield* nowIso;
      yield* database.transaction(() =>
        Effect.gen(function* proposeEffect() {
          yield* database
            .insert(storedScripts)
            .values({
              storedScriptId: proposed.storedScriptId,
              ownerId,
              state: "proposed",
              version: 1,
              trustLevel: proposed.trustLevel,
              sourceEventId: proposed.sourceEventId,
              createdAt: now,
              triggerId:
                proposed.start._tag === "TriggerFire"
                  ? proposed.start.triggerId
                  : null,
            })
            .onConflictDoNothing();
          yield* database
            .insert(storedScriptVersions)
            .values({
              storedScriptId: proposed.storedScriptId,
              version: 1,
              ...versionColumnsOf(proposed),
              createdAt: now,
            })
            .onConflictDoNothing();
        })
      );
    });

    const proposeVersion = Effect.fnUntraced(function* proposeVersion(
      proposed: ProposedStoredScriptVersion
    ) {
      const now = yield* nowIso;
      yield* database.transaction(() =>
        Effect.gen(function* proposeVersionEffect() {
          const [highest] = yield* database
            .select({ version: max(storedScriptVersions.version) })
            .from(storedScriptVersions)
            .where(
              eq(storedScriptVersions.storedScriptId, proposed.storedScriptId)
            );
          yield* database.insert(storedScriptVersions).values({
            storedScriptId: proposed.storedScriptId,
            version: (highest?.version ?? 0) + 1,
            ...versionColumnsOf(proposed),
            proposalId: proposed.proposalId,
            createdAt: now,
          });
        })
      );
    });

    const completeLook = (
      storedScriptId: string,
      version: number,
      dryRunIntents: number
    ) =>
      database
        .update(storedScriptVersions)
        .set({ awaitsLook: false, dryRunIntents })
        .where(versionIs(storedScriptId, version))
        .pipe(Effect.asVoid);

    const activate = (
      storedScriptId: string,
      {
        trustLevel,
        scheduleId,
      }: { trustLevel: TrustLevel; scheduleId: string | null }
    ) =>
      database
        .update(storedScripts)
        .set({ state: "active", trustLevel, scheduleId })
        .where(
          and(
            eq(storedScripts.storedScriptId, storedScriptId),
            eq(storedScripts.state, "proposed")
          )
        )
        .returning({ id: storedScripts.storedScriptId })
        .pipe(Effect.map(changedRows));

    const applyVersion = Effect.fnUntraced(function* applyVersion(
      current: Pick<StoredScript, "storedScriptId" | "version" | "trustLevel">,
      next: { readonly version: number; readonly trustLevel: TrustLevel }
    ) {
      const rows = yield* database
        .update(storedScripts)
        .set({
          version: next.version,
          trustLevel: leastTrusted([current.trustLevel, next.trustLevel]),
        })
        .where(
          and(
            eq(storedScripts.storedScriptId, current.storedScriptId),
            eq(storedScripts.version, current.version),
            inArray(storedScripts.state, ["active", "paused"])
          )
        )
        .returning({ id: storedScripts.storedScriptId });
      return changedRows(rows);
    });

    const startForTrigger = (
      { storedScriptId, storedScriptVersion }: FireAction,
      { trustLevel }: { readonly trustLevel: TrustLevel }
    ) =>
      database
        .update(storedScripts)
        .set({ state: "active", version: storedScriptVersion, trustLevel })
        .where(
          and(
            eq(storedScripts.storedScriptId, storedScriptId),
            isNotNull(storedScripts.triggerId),
            inArray(storedScripts.state, ["proposed", "active", "paused"])
          )
        )
        .returning({ id: storedScripts.storedScriptId })
        .pipe(Effect.map(changedRows));

    const moveState = (
      storedScriptId: string,
      from: readonly StoredScriptState[],
      to: StoredScriptState
    ) =>
      database
        .update(storedScripts)
        .set({ state: to })
        .where(
          and(
            eq(storedScripts.storedScriptId, storedScriptId),
            inArray(storedScripts.state, [...from])
          )
        )
        .returning({ id: storedScripts.storedScriptId })
        .pipe(Effect.map(changedRows));

    const pause = (storedScriptId: string) =>
      moveState(storedScriptId, ["active"], "paused");

    const resume = (
      current: Pick<StoredScript, "storedScriptId" | "version" | "trustLevel">,
      trustLevel: TrustLevel
    ) =>
      database
        .update(storedScripts)
        .set({
          state: "active",
          trustLevel: leastTrusted([current.trustLevel, trustLevel]),
        })
        .where(
          and(
            eq(storedScripts.storedScriptId, current.storedScriptId),
            eq(storedScripts.version, current.version),
            eq(storedScripts.state, "paused")
          )
        )
        .returning({ id: storedScripts.storedScriptId })
        .pipe(Effect.map(changedRows));

    const stop = (storedScriptId: string) =>
      moveState(storedScriptId, ["active", "paused"], "stopped");

    const deleteScripts = (storedScriptIds: readonly string[]) =>
      Effect.all(
        [storedScriptRuns, storedScriptVersions, storedScripts].map((table) =>
          database
            .delete(table)
            .where(inArray(table.storedScriptId, [...storedScriptIds]))
        ),
        { discard: true }
      );

    const discard = (storedScriptId: string) =>
      database.transaction(() => deleteScripts([storedScriptId]));

    const dropVersion = (storedScriptId: string, version: number) =>
      database
        .delete(storedScriptVersions)
        .where(versionIs(storedScriptId, version))
        .pipe(Effect.asVoid);

    const dropProposedBefore = Effect.fnUntraced(function* dropProposedBefore(
      createdBefore: string
    ) {
      const stale = yield* database
        .select({ storedScriptId: storedScripts.storedScriptId })
        .from(storedScripts)
        .where(
          and(
            eq(storedScripts.state, "proposed"),
            lt(storedScripts.createdAt, createdBefore)
          )
        );
      yield* deleteScripts(stale.map(({ storedScriptId }) => storedScriptId));
      yield* database
        .delete(storedScriptVersions)
        .where(
          and(
            isNotNull(storedScriptVersions.proposalId),
            lt(storedScriptVersions.createdAt, createdBefore),
            gt(
              storedScriptVersions.version,
              sql`(SELECT ${storedScripts.version} FROM ${storedScripts} WHERE ${storedScripts.storedScriptId} = ${storedScriptVersions.storedScriptId})`
            )
          )
        );
    });

    const startRun = Effect.fnUntraced(function* startRun(run: StartedRun) {
      const rows = yield* database
        .insert(storedScriptRuns)
        .values({
          runEventId: run.runEventId,
          storedScriptId: run.storedScriptId,
          version: run.version,
          state: "running",
          trustLevel: run.trustLevel,
          recordIds: encodeRecordIds(run.recordIds),
          startedAt: yield* nowIso,
        })
        .onConflictDoNothing()
        .returning({ id: storedScriptRuns.runEventId });
      return changedRows(rows);
    });

    const runState = (runEventId: string) =>
      database
        .select({ state: storedScriptRuns.state })
        .from(storedScriptRuns)
        .where(eq(storedScriptRuns.runEventId, runEventId))
        .pipe(
          Effect.map((rows) =>
            Option.fromNullishOr(rows[0]).pipe(Option.map(({ state }) => state))
          )
        );

    const endRun = (
      runEventId: string,
      {
        state,
        failureKind,
        recordIds,
      }: {
        readonly state: Exclude<StoredScriptRunState, "running">;
        readonly failureKind: string | null;
        readonly recordIds: readonly string[];
      }
    ) =>
      database
        .update(storedScriptRuns)
        .set({ state, failureKind, recordIds: encodeRecordIds(recordIds) })
        .where(eq(storedScriptRuns.runEventId, runEventId))
        .pipe(Effect.asVoid);

    return {
      byId,
      byVersion,
      versionOfProposal,
      listIn,
      propose,
      proposeVersion,
      completeLook,
      activate,
      applyVersion,
      startForTrigger,
      pause,
      resume,
      stop,
      discard,
      dropVersion,
      dropProposedBefore,
      startRun,
      runState,
      endRun,
    };
  });

export class StoredScripts extends Context.Service<
  StoredScripts,
  Effect.Success<ReturnType<typeof makeStoredScripts>>
>()("StoredScripts") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(StoredScripts, makeStoredScripts(ownerId));
}
