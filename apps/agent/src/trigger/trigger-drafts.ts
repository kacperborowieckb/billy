import { and, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { encodeMatches } from "./trigger-matches.ts";
import type { TriggerMatch } from "./trigger-matches.ts";
import { encodeTriggerRead } from "./trigger-read.ts";
import type { TriggerRead } from "./trigger-read.ts";
import type { FireAction } from "./trigger-rows.ts";
import {
  triggerFireKeys,
  triggerFires,
  triggerNotices,
  triggers,
  triggerVersions,
} from "./trigger-schema.ts";
import { encodeTriggerSources, watchedColumnsOf } from "./trigger-sources.ts";
import type { TriggerSources } from "./trigger-sources.ts";

type Database = AgentStorage["Service"]["database"];

export interface ProposedTrigger {
  readonly triggerId: string;
  readonly sourceEventId: string;
  readonly trustLevel: TrustLevel;
  readonly label: string;
  readonly whenLine: string;
  readonly goal: string;
  readonly script: string;
  readonly sources: TriggerSources;
  readonly read: TriggerRead | undefined;
  readonly awaitsLook: boolean;
  readonly dryRunMatches: readonly TriggerMatch[];
  readonly endsAt: string;
  readonly fireAction: FireAction | undefined;
  readonly goalPlanId?: string;
}

export type ProposedVersion = Pick<
  ProposedTrigger,
  | "triggerId"
  | "label"
  | "whenLine"
  | "goal"
  | "script"
  | "sources"
  | "read"
  | "awaitsLook"
  | "dryRunMatches"
  | "endsAt"
  | "fireAction"
> & { readonly proposalId: string };

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

export const insertFireKeys = (
  database: Database,
  triggerId: string,
  keys: readonly string[]
) =>
  Effect.forEach(
    keys,
    (fireKey) =>
      database
        .insert(triggerFireKeys)
        .values({ triggerId, fireKey })
        .onConflictDoNothing(),
    { discard: true }
  );

const versionIs = (triggerId: string, version: number) =>
  and(
    eq(triggerVersions.triggerId, triggerId),
    eq(triggerVersions.version, version)
  );

export const deleteTriggerRows = (
  database: Database,
  triggerIds: readonly string[]
) =>
  Effect.all(
    [
      triggerFires,
      triggerFireKeys,
      triggerNotices,
      triggerVersions,
      triggers,
    ].map((table) =>
      database.delete(table).where(inArray(table.triggerId, [...triggerIds]))
    ),
    { discard: true }
  );

export const makeTriggerDrafts = (database: Database, ownerId: OwnerId) => {
  const deleteRows = (triggerIds: readonly string[]) =>
    deleteTriggerRows(database, triggerIds);

  const dropProposedBefore = Effect.fnUntraced(function* dropProposedBefore(
    createdBefore: string
  ) {
    const stale = yield* database
      .select({ triggerId: triggers.triggerId })
      .from(triggers)
      .where(
        and(
          eq(triggers.state, "proposed"),
          isNull(triggers.goalPlanId),
          lt(triggers.createdAt, createdBefore)
        )
      );
    yield* deleteRows(stale.map(({ triggerId }) => triggerId));
    yield* database
      .delete(triggerVersions)
      .where(
        and(
          isNotNull(triggerVersions.proposalId),
          lt(triggerVersions.createdAt, createdBefore),
          gt(
            triggerVersions.version,
            sql`(SELECT ${triggers.version} FROM ${triggers} WHERE ${triggers.triggerId} = ${triggerVersions.triggerId})`
          )
        )
      );
  });

  const insertVersion = (
    proposed: Omit<ProposedVersion, "proposalId"> & {
      readonly proposalId?: string;
    },
    version: number,
    createdAt: string
  ) =>
    database.insert(triggerVersions).values({
      triggerId: proposed.triggerId,
      version,
      label: proposed.label,
      whenLine: proposed.whenLine,
      goal: proposed.goal,
      script: proposed.script,
      sources: encodeTriggerSources(proposed.sources),
      read:
        proposed.read === undefined ? null : encodeTriggerRead(proposed.read),
      awaitsLook: proposed.awaitsLook,
      dryRunMatches: encodeMatches(proposed.dryRunMatches),
      endsAt: proposed.endsAt,
      createdAt,
      proposalId: proposed.proposalId ?? null,
      storedScriptId: proposed.fireAction?.storedScriptId ?? null,
      storedScriptVersion: proposed.fireAction?.storedScriptVersion ?? null,
    });

  const propose = (proposed: ProposedTrigger) =>
    database.transaction(() =>
      Effect.gen(function* proposeEffect() {
        const createdAt = yield* nowIso;
        const { triggerId, sources } = proposed;
        yield* database.insert(triggers).values({
          triggerId,
          ownerId,
          state: "proposed",
          version: 1,
          trustLevel: proposed.trustLevel,
          sourceEventId: proposed.sourceEventId,
          createdAt,
          goalPlanId: proposed.goalPlanId ?? null,
          ...watchedColumnsOf(sources),
        });
        yield* insertVersion(proposed, 1, createdAt);
        yield* insertFireKeys(
          database,
          triggerId,
          proposed.dryRunMatches.map(({ key }) => key)
        );
      })
    );

  const proposeVersion = (proposed: ProposedVersion) =>
    database.transaction(() =>
      Effect.gen(function* proposeVersionEffect() {
        const [highest] = yield* database
          .select({
            version: sql<number>`max(${triggerVersions.version})`,
          })
          .from(triggerVersions)
          .where(eq(triggerVersions.triggerId, proposed.triggerId));
        yield* insertVersion(
          proposed,
          (highest?.version ?? 0) + 1,
          yield* nowIso
        );
      })
    );

  const completeLook = (
    { triggerId, version }: { triggerId: string; version: number },
    dryRunMatches: readonly TriggerMatch[],
    { isFirstVersion }: { readonly isFirstVersion: boolean }
  ) =>
    database.transaction(() =>
      Effect.gen(function* completeLookEffect() {
        const lookedAt = yield* nowIso;
        yield* database
          .update(triggerVersions)
          .set({
            awaitsLook: false,
            dryRunMatches: encodeMatches(dryRunMatches),
            createdAt: lookedAt,
          })
          .where(versionIs(triggerId, version));
        if (isFirstVersion) {
          yield* database
            .update(triggers)
            .set({ createdAt: lookedAt })
            .where(eq(triggers.triggerId, triggerId));
          yield* insertFireKeys(
            database,
            triggerId,
            dryRunMatches.map(({ key }) => key)
          );
        }
      })
    );

  const dropVersion = (triggerId: string, version: number) =>
    database
      .delete(triggerVersions)
      .where(versionIs(triggerId, version))
      .pipe(Effect.asVoid);

  return {
    deleteRows,
    dropProposedBefore,
    propose,
    proposeVersion,
    completeLook,
    dropVersion,
  };
};
