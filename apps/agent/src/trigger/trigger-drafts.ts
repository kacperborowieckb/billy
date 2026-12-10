import { and, eq, gt, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { encodeMatches } from "./trigger-matches.ts";
import type { TriggerMatch } from "./trigger-matches.ts";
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
  readonly dryRunMatches: readonly TriggerMatch[];
  readonly endsAt: string;
}

export type ProposedVersion = Pick<
  ProposedTrigger,
  | "triggerId"
  | "label"
  | "whenLine"
  | "goal"
  | "script"
  | "sources"
  | "dryRunMatches"
  | "endsAt"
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

export const makeTriggerDrafts = (database: Database, ownerId: OwnerId) => {
  const deleteRows = (triggerIds: readonly string[]) =>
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

  const dropProposedBefore = Effect.fnUntraced(function* dropProposedBefore(
    createdBefore: string
  ) {
    const stale = yield* database
      .select({ triggerId: triggers.triggerId })
      .from(triggers)
      .where(
        and(
          eq(triggers.state, "proposed"),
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
      dryRunMatches: encodeMatches(proposed.dryRunMatches),
      endsAt: proposed.endsAt,
      createdAt,
      proposalId: proposed.proposalId ?? null,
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

  return { deleteRows, dropProposedBefore, propose, proposeVersion };
};
