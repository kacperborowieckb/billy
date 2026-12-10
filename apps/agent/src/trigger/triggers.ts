import { and, asc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Semaphore } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import { sha256Hex } from "../sha256-hex.ts";
import {
  decodeMatches,
  decodeMatchValues,
  encodeMatches,
  encodeMatchValues,
} from "./trigger-matches.ts";
import type { MatchValues, TriggerMatch } from "./trigger-matches.ts";
import {
  triggerFireKeys,
  triggerFires,
  triggers,
  triggerVersions,
} from "./trigger-schema.ts";
import {
  decodeTriggerSources,
  encodeTriggerSources,
} from "./trigger-sources.ts";
import type { TriggerSources } from "./trigger-sources.ts";
import type { TriggerState } from "./trigger-values.ts";

export interface StoredTrigger {
  readonly triggerId: string;
  readonly state: TriggerState;
  readonly version: number;
  readonly trustLevel: TrustLevel;
  readonly label: string;
  readonly whenLine: string;
  readonly goal: string;
  readonly script: string;
  readonly sources: TriggerSources;
  readonly dryRunMatches: readonly TriggerMatch[];
  readonly endsAt: string;
  readonly createdAt: string;
  readonly wakeSequence: number;
  readonly usageDay: string | null;
  readonly lastCheckedAt: string | null;
}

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

export interface StoredFire {
  readonly fireId: string;
  readonly triggerId: string;
  readonly version: number;
  readonly matchValues: MatchValues;
  readonly trustLevel: TrustLevel;
  readonly readUntrustedFileText: boolean;
  readonly recordIds: readonly string[];
  readonly firedAt: string;
}

export interface CheckedMatches {
  readonly triggerId: string;
  readonly version: number;
  readonly wakeSequence: number;
  readonly matches: readonly TriggerMatch[];
  readonly trustLevel: TrustLevel;
  readonly readUntrustedFileText: boolean;
  readonly recordIds: readonly string[];
}

export interface CommittedCheck {
  readonly checkCount: number;
  readonly fired: readonly TriggerMatch[];
}

const storedTriggerOf = ({
  triggers: trigger,
  trigger_versions: version,
}: {
  readonly triggers: typeof triggers.$inferSelect;
  readonly trigger_versions: typeof triggerVersions.$inferSelect;
}): StoredTrigger => ({
  triggerId: trigger.triggerId,
  state: trigger.state,
  version: trigger.version,
  trustLevel: trigger.trustLevel,
  label: version.label,
  whenLine: version.whenLine,
  goal: version.goal,
  script: version.script,
  sources: decodeTriggerSources(version.sources),
  dryRunMatches: decodeMatches(version.dryRunMatches),
  endsAt: version.endsAt,
  createdAt: trigger.createdAt,
  wakeSequence: trigger.wakeSequence,
  usageDay: trigger.usageDay,
  lastCheckedAt: trigger.lastCheckedAt,
});

const storedFireOf = (row: typeof triggerFires.$inferSelect): StoredFire => ({
  fireId: row.fireId,
  triggerId: row.triggerId,
  version: row.version,
  matchValues: decodeMatchValues(row.matchValues),
  trustLevel: row.trustLevel,
  readUntrustedFileText: row.readUntrustedFileText,
  recordIds: JSON.parse(row.recordIds) as string[],
  firedAt: row.firedAt,
});

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

const makeTriggers = (ownerId: OwnerId) =>
  Effect.gen(function* makeTriggersEffect() {
    const { database } = yield* AgentStorage;
    const inbox = yield* Inbox;
    const checking = yield* Semaphore.make(1);

    const withVersion = () =>
      database
        .select()
        .from(triggers)
        .innerJoin(
          triggerVersions,
          and(
            eq(triggerVersions.triggerId, triggers.triggerId),
            eq(triggerVersions.version, triggers.version)
          )
        );

    const byId = (triggerId: string) =>
      withVersion()
        .where(eq(triggers.triggerId, triggerId))
        .pipe(
          Effect.map((rows) =>
            Option.fromNullishOr(rows[0]).pipe(Option.map(storedTriggerOf))
          )
        );

    const listActive = withVersion()
      .where(eq(triggers.state, "active"))
      .orderBy(asc(triggers.createdAt), asc(triggers.triggerId))
      .pipe(Effect.map((rows) => rows.map(storedTriggerOf)));

    const woken = Effect.gen(function* wokenEffect() {
      const rows = yield* withVersion()
        .where(
          and(
            eq(triggers.state, "active"),
            gt(triggers.wakeSequence, triggers.checkedSequence),
            gt(triggerVersions.endsAt, yield* nowIso)
          )
        )
        .orderBy(asc(triggers.createdAt), asc(triggers.triggerId));
      return rows.map(storedTriggerOf);
    });

    const deleteRows = (triggerIds: readonly string[]) =>
      Effect.all(
        [triggerFires, triggerFireKeys, triggerVersions, triggers].map(
          (table) =>
            database
              .delete(table)
              .where(inArray(table.triggerId, [...triggerIds]))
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
    });

    const insertKeys = (triggerId: string, keys: readonly string[]) =>
      Effect.forEach(
        keys,
        (fireKey) =>
          database.insert(triggerFireKeys).values({ triggerId, fireKey }),
        { discard: true }
      );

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
            watchedTrackerIds: JSON.stringify(sources.trackerIds ?? []),
            watchesNotes: sources.notes ?? false,
            watchesFileExtracts: sources.fileExtracts ?? false,
          });
          yield* database.insert(triggerVersions).values({
            triggerId,
            version: 1,
            label: proposed.label,
            whenLine: proposed.whenLine,
            goal: proposed.goal,
            script: proposed.script,
            sources: encodeTriggerSources(sources),
            dryRunMatches: encodeMatches(proposed.dryRunMatches),
            endsAt: proposed.endsAt,
            createdAt,
          });
          yield* insertKeys(
            triggerId,
            proposed.dryRunMatches.map(({ key }) => key)
          );
        })
      );

    const activate = (triggerId: string, trustLevel: TrustLevel) =>
      database
        .update(triggers)
        .set({ state: "active", trustLevel, wakeSequence: 1 })
        .where(
          and(eq(triggers.triggerId, triggerId), eq(triggers.state, "proposed"))
        )
        .pipe(Effect.asVoid);

    const recordUsageDay = (triggerId: string, usageDay: string) =>
      database
        .update(triggers)
        .set({ usageDay })
        .where(eq(triggers.triggerId, triggerId))
        .pipe(Effect.asVoid);

    const currentCheck = (triggerId: string, version: number) =>
      database
        .select({ checkCount: triggers.checkCount })
        .from(triggers)
        .where(
          and(
            eq(triggers.triggerId, triggerId),
            eq(triggers.version, version),
            eq(triggers.state, "active")
          )
        )
        .pipe(Effect.map((rows) => Option.fromNullishOr(rows[0])));

    const insertFire = Effect.fnUntraced(function* insertFire(
      checked: CheckedMatches,
      match: TriggerMatch,
      checkCount: number
    ) {
      const { triggerId, version } = checked;
      const keyHash = yield* sha256Hex(match.key);
      const fireId = `${triggerId}:${version}:${keyHash}:${checkCount}`;
      const firedAt = yield* nowIso;
      yield* database.insert(triggerFires).values({
        fireId,
        triggerId,
        version,
        fireKey: match.key,
        matchValues: encodeMatchValues(match.values),
        trustLevel: checked.trustLevel,
        readUntrustedFileText: checked.readUntrustedFileText,
        recordIds: JSON.stringify(checked.recordIds),
        firedAt,
      });
      yield* inbox.store({ _tag: "TriggerFired", fireId });
    });

    const commitCheck = (checked: CheckedMatches) =>
      database.transaction(() =>
        Effect.gen(function* commitCheckEffect() {
          const { triggerId, version, matches } = checked;
          const current = yield* currentCheck(triggerId, version);
          if (Option.isNone(current)) {
            return Option.none<CommittedCheck>();
          }
          const checkCount = current.value.checkCount + 1;
          const stored = yield* database
            .select({ fireKey: triggerFireKeys.fireKey })
            .from(triggerFireKeys)
            .where(eq(triggerFireKeys.triggerId, triggerId));
          const storedKeys = new Set(stored.map(({ fireKey }) => fireKey));
          const fired = matches.filter(({ key }) => !storedKeys.has(key));
          yield* database
            .delete(triggerFireKeys)
            .where(eq(triggerFireKeys.triggerId, triggerId));
          yield* insertKeys(
            triggerId,
            matches.map(({ key }) => key)
          );
          yield* Effect.forEach(
            fired,
            (match) => insertFire(checked, match, checkCount),
            { discard: true }
          );
          yield* database
            .update(triggers)
            .set({
              checkCount,
              checkedSequence: checked.wakeSequence,
              lastCheckedAt: yield* nowIso,
              lastFailure: null,
            })
            .where(eq(triggers.triggerId, triggerId));
          return Option.some<CommittedCheck>({ checkCount, fired });
        })
      );

    const recordFailedCheck = (
      triggerId: string,
      wakeSequence: number,
      failureKind: string
    ) =>
      database
        .update(triggers)
        .set({
          checkedSequence: wakeSequence,
          checkCount: sql`${triggers.checkCount} + 1`,
          lastFailure: failureKind,
        })
        .where(eq(triggers.triggerId, triggerId))
        .returning({ checkCount: triggers.checkCount })
        .pipe(Effect.map((rows) => rows[0]?.checkCount ?? 0));

    const fireById = (fireId: string) =>
      database
        .select()
        .from(triggerFires)
        .where(eq(triggerFires.fireId, fireId))
        .pipe(
          Effect.map((rows) =>
            Option.fromNullishOr(rows[0]).pipe(Option.map(storedFireOf))
          )
        );

    const holdFire = (fireId: string, until: DateTime.Utc) =>
      database
        .update(triggerFires)
        .set({ heldUntil: DateTime.formatIso(until) })
        .where(eq(triggerFires.fireId, fireId))
        .pipe(Effect.asVoid);

    const forget = (triggerIds: readonly string[]) =>
      database.transaction(() => deleteRows(triggerIds));

    const allIds = database
      .select({ triggerId: triggers.triggerId })
      .from(triggers)
      .pipe(Effect.map((rows) => rows.map(({ triggerId }) => triggerId)));

    return {
      byId,
      listActive,
      woken,
      dropProposedBefore,
      propose,
      activate,
      recordUsageDay,
      commitCheck,
      recordFailedCheck,
      fireById,
      holdFire,
      forget,
      allIds,
      oneCheckAtATime: checking.withPermits(1),
    };
  });

export class Triggers extends Context.Service<
  Triggers,
  Effect.Success<ReturnType<typeof makeTriggers>>
>()("Triggers") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(Triggers, makeTriggers(ownerId));
}
