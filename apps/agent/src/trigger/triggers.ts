import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  notInArray,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Semaphore } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import { ownWorkStateIn, wasMissedIn } from "../own-work/own-work-state.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { lookAgainIn } from "./look-again.ts";
import { insertFireKeys, makeTriggerDrafts } from "./trigger-drafts.ts";
import { makeTriggerLifecycle } from "./trigger-lifecycle.ts";
import { encodeMatchValues } from "./trigger-matches.ts";
import type { TriggerMatch } from "./trigger-matches.ts";
import { storedFireOf, storedTriggerOf } from "./trigger-rows.ts";
import type {
  CheckedMatches,
  CommittedCheck,
  StoredTrigger,
} from "./trigger-rows.ts";
import {
  triggerFireKeys,
  triggerFires,
  triggers,
  triggerVersions,
} from "./trigger-schema.ts";
import type { TriggerState } from "./trigger-values.ts";
import { makeWatchesFiredOn } from "./watches-fired-on.ts";

export type { StoredFire, StoredTrigger } from "./trigger-rows.ts";

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

const sameSinceForget = ({
  triggerId,
  forgetCount,
}: Pick<StoredTrigger, "triggerId" | "forgetCount">) =>
  and(eq(triggers.triggerId, triggerId), eq(triggers.forgetCount, forgetCount));

const makeTriggers = (ownerId: OwnerId) =>
  Effect.gen(function* makeTriggersEffect() {
    const { database } = yield* AgentStorage;
    const inbox = yield* Inbox;
    const checking = yield* Semaphore.make(1);
    const polling = yield* Semaphore.make(1);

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

    const watchesIn = (states: readonly TriggerState[]) =>
      withVersion()
        .where(inArray(triggers.state, [...states]))
        .orderBy(asc(triggers.createdAt), asc(triggers.triggerId))
        .pipe(Effect.map((rows) => rows.map(storedTriggerOf)));

    const listWatches = watchesIn(["active", "paused", "ended"]);

    const listEveryWatch = watchesIn(["active", "paused", "ended", "stopped"]);

    const versionWhere = (condition: SQL | undefined) =>
      database
        .select()
        .from(triggers)
        .innerJoin(
          triggerVersions,
          eq(triggerVersions.triggerId, triggers.triggerId)
        )
        .where(condition)
        .pipe(
          Effect.map((rows) =>
            Option.fromNullishOr(rows[0]).pipe(Option.map(storedTriggerOf))
          )
        );

    const byVersion = (triggerId: string, version: number) =>
      versionWhere(
        and(
          eq(triggers.triggerId, triggerId),
          eq(triggerVersions.version, version)
        )
      );

    const versionOfProposal = (proposalId: string) =>
      versionWhere(eq(triggerVersions.proposalId, proposalId));

    const {
      deleteRows,
      dropProposedBefore,
      propose,
      proposeVersion,
      completeLook,
      dropVersion,
    } = makeTriggerDrafts(database, ownerId);

    const woken = Effect.gen(function* wokenEffect() {
      const rows = yield* withVersion()
        .where(
          and(
            eq(triggers.state, "active"),
            isNull(triggerVersions.read),
            gt(triggers.wakeSequence, triggers.checkedSequence),
            gt(triggerVersions.endsAt, yield* nowIso)
          )
        )
        .orderBy(asc(triggers.createdAt), asc(triggers.triggerId));
      return rows.map(storedTriggerOf);
    });

    const duePolls = Effect.gen(function* duePollsEffect() {
      const now = yield* nowIso;
      const rows = yield* withVersion()
        .where(
          and(
            eq(triggers.state, "active"),
            lte(triggers.nextPollAt, now),
            gt(triggerVersions.endsAt, now)
          )
        )
        .orderBy(asc(triggers.nextPollAt), asc(triggers.triggerId));
      return rows.map(storedTriggerOf);
    });

    const scheduleNextPoll = (triggerId: string, at: DateTime.Utc) =>
      database
        .update(triggers)
        .set({ nextPollAt: DateTime.formatIso(at) })
        .where(eq(triggers.triggerId, triggerId))
        .pipe(Effect.asVoid);

    const activate = (
      { triggerId, read }: Pick<StoredTrigger, "triggerId" | "read">,
      trustLevel: TrustLevel
    ) =>
      nowIso.pipe(
        Effect.flatMap((watchedSince) =>
          database
            .update(triggers)
            .set({
              state: "active",
              trustLevel,
              wakeSequence: 1,
              watchedSince,
              nextPollAt: read === undefined ? null : watchedSince,
            })
            .where(
              and(
                eq(triggers.triggerId, triggerId),
                eq(triggers.state, "proposed")
              )
            )
        ),
        Effect.asVoid
      );

    const recordUsageDay = (triggerId: string, usageDay: string) =>
      database
        .update(triggers)
        .set({ usageDay })
        .where(eq(triggers.triggerId, triggerId))
        .pipe(Effect.asVoid);

    const isStillCurrent = (trigger: StoredTrigger) =>
      database
        .select({ triggerId: triggers.triggerId })
        .from(triggers)
        .where(
          and(
            sameSinceForget(trigger),
            eq(triggers.version, trigger.version),
            eq(triggers.state, "active")
          )
        )
        .pipe(Effect.map((rows) => rows.length > 0));

    const currentCheck = (checked: CheckedMatches) =>
      database
        .select({
          checkCount: triggers.checkCount,
          lookedAt: sql<string>`coalesce(${triggers.lastCheckedAt}, ${triggers.watchedSince}, ${triggers.createdAt})`,
        })
        .from(triggers)
        .where(
          and(
            sameSinceForget(checked),
            eq(triggers.version, checked.version),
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
          const { triggerId, matches } = checked;
          const current = yield* currentCheck(checked);
          if (Option.isNone(current)) {
            return Option.none<CommittedCheck>();
          }
          const checkCount = current.value.checkCount + 1;
          const stored = yield* database
            .select({ fireKey: triggerFireKeys.fireKey })
            .from(triggerFireKeys)
            .where(eq(triggerFireKeys.triggerId, triggerId));
          const storedKeys = new Set(stored.map(({ fireKey }) => fireKey));
          const isFirstLook = wasMissedIn(
            yield* ownWorkStateIn(database),
            DateTime.makeUnsafe(current.value.lookedAt)
          );
          const fired = isFirstLook
            ? []
            : matches.filter(({ key }) => !storedKeys.has(key));
          yield* database.delete(triggerFireKeys).where(
            and(
              eq(triggerFireKeys.triggerId, triggerId),
              notInArray(
                triggerFireKeys.fireKey,
                matches.map(({ key }) => key)
              )
            )
          );
          yield* insertFireKeys(
            database,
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
              failingSince: null,
              toldUnchecked: false,
            })
            .where(eq(triggers.triggerId, triggerId));
          return Option.some<CommittedCheck>({ checkCount, fired });
        })
      );

    const clearRecordRetry = (triggerId: string) =>
      database
        .update(triggers)
        .set({ nextPollAt: null })
        .where(eq(triggers.triggerId, triggerId))
        .pipe(Effect.asVoid);

    const recordFailedCheck = (trigger: StoredTrigger, failureKind: string) =>
      database
        .update(triggers)
        .set({
          checkedSequence: trigger.wakeSequence,
          checkCount: sql`${triggers.checkCount} + 1`,
          lastFailure: failureKind,
        })
        .where(sameSinceForget(trigger))
        .returning({ checkCount: triggers.checkCount })
        .pipe(
          Effect.map((rows) =>
            Option.fromNullishOr(rows[0]).pipe(
              Option.map(({ checkCount }) => checkCount)
            )
          )
        );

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

    const discard = (triggerId: string) =>
      database.transaction(() => deleteRows([triggerId]));

    return {
      ...makeTriggerLifecycle(database),
      dropProposedBefore,
      propose,
      proposeVersion,
      byId,
      byVersion,
      versionOfProposal,
      listWatches,
      listEveryWatch,
      isStillCurrent,
      woken,
      duePolls,
      scheduleNextPoll,
      completeLook,
      dropVersion,
      activate,
      recordUsageDay,
      commitCheck,
      recordFailedCheck,
      lookAgain: lookAgainIn(database),
      clearRecordRetry,
      fireById,
      watchesFiredOn: makeWatchesFiredOn(database),
      holdFire,
      discard,
      oneCheckAtATime: checking.withPermits(1),
      onePollAtATime: polling.withPermits(1),
    };
  });

export class Triggers extends Context.Service<
  Triggers,
  Effect.Success<ReturnType<typeof makeTriggers>>
>()("Triggers") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(Triggers, makeTriggers(ownerId));
}
