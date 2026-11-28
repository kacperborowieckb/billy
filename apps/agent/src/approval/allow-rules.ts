import { and, eq, gt, lte, min } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { AllowRuleEndReason } from "../personal-agent/storage-values.ts";
import type { AllowRuleSubject, AllowRuleTarget } from "./allow-rule.ts";
import { allowRules } from "./allow-rules-schema.ts";

export interface AllowRuleStart {
  readonly eventId: string;
  readonly allowRuleId: string;
  readonly subject: AllowRuleSubject;
  readonly expiresAt: DateTime.Utc;
}

type EndedRule = typeof allowRules.$inferSelect;

const ofTarget = ({ catalogId, tool }: AllowRuleTarget) =>
  and(eq(allowRules.catalogId, catalogId), eq(allowRules.tool, tool));

export const earliestAllowRuleExpiryAt = (
  database: AgentStorage["Service"]["database"]
) =>
  database
    .select({ expiresAt: min(allowRules.expiresAt) })
    .from(allowRules)
    .pipe(
      Effect.map(([row]) =>
        Option.fromNullishOr(row?.expiresAt).pipe(
          Option.map((expiresAt) => DateTime.makeUnsafe(expiresAt))
        )
      )
    );

const makeAllowRules = Effect.gen(function* makeAllowRulesEffect() {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;

  const journalEnd = (
    { allowRuleId, catalogId, tool }: EndedRule,
    reason: AllowRuleEndReason,
    eventId = `allow-rule-ended:${allowRuleId}`
  ) =>
    journal.append({
      _tag: "AllowRuleEnded",
      eventId,
      allowRuleId,
      catalogId,
      tool,
      reason,
    });

  const endWhere = (
    condition: SQL | undefined,
    reason: AllowRuleEndReason,
    eventId?: string
  ) =>
    database.transaction(() =>
      Effect.gen(function* endAllowRulesEffect() {
        const now = DateTime.formatIso(yield* DateTime.now);
        const ended = yield* database
          .delete(allowRules)
          .where(condition)
          .returning();
        yield* Effect.forEach(
          ended,
          (rule) =>
            rule.expiresAt <= now
              ? journalEnd(rule, "expired")
              : journalEnd(rule, reason, eventId),
          { discard: true }
        );
      })
    );

  const start = ({
    eventId,
    allowRuleId,
    subject,
    expiresAt,
  }: AllowRuleStart) =>
    database.transaction(() =>
      Effect.gen(function* startAllowRuleEffect() {
        const { catalogId, tool, fingerprint } = subject;
        const expiresAtText = DateTime.formatIso(expiresAt);
        yield* endWhere(ofTarget(subject), "replaced", eventId);
        yield* database.insert(allowRules).values({
          catalogId,
          tool,
          fingerprint,
          allowRuleId,
          expiresAt: expiresAtText,
        });
        yield* journal.append({
          _tag: "AllowRuleStarted",
          eventId,
          allowRuleId,
          catalogId,
          tool,
          expiresAt: expiresAtText,
        });
      })
    );

  const activeRuleFor = Effect.fnUntraced(function* activeRuleFor(
    subject: AllowRuleSubject
  ) {
    const now = DateTime.formatIso(yield* DateTime.now);
    const rows = yield* database
      .select({ allowRuleId: allowRules.allowRuleId })
      .from(allowRules)
      .where(
        and(
          ofTarget(subject),
          eq(allowRules.fingerprint, subject.fingerprint),
          gt(allowRules.expiresAt, now)
        )
      );
    return Option.fromNullishOr(rows.at(0)?.allowRuleId);
  });

  const endRejected = (eventId: string, target: AllowRuleTarget) =>
    endWhere(ofTarget(target), "rejected", eventId);

  const endExpired = DateTime.now.pipe(
    Effect.flatMap((now) =>
      endWhere(lte(allowRules.expiresAt, DateTime.formatIso(now)), "expired")
    )
  );

  const endOfConnection = (catalogId: string) =>
    endWhere(eq(allowRules.catalogId, catalogId), "connection_removed");

  const endOfChangedDefinitions = Effect.fnUntraced(
    function* endOfChangedDefinitions(
      catalogId: string,
      definitions: readonly Pick<AllowRuleSubject, "fingerprint" | "tool">[]
    ) {
      const rules = yield* database
        .select()
        .from(allowRules)
        .where(eq(allowRules.catalogId, catalogId));
      const changed = rules.filter(
        (rule) =>
          !definitions.some(
            ({ tool, fingerprint }) =>
              tool === rule.tool && fingerprint === rule.fingerprint
          )
      );
      yield* Effect.forEach(
        changed,
        (rule) => endWhere(ofTarget(rule), "definition_changed"),
        { discard: true }
      );
    }
  );

  return {
    start,
    activeRuleFor,
    endRejected,
    endExpired,
    endOfConnection,
    endOfChangedDefinitions,
  };
});

export class AllowRules extends Context.Service<
  AllowRules,
  Effect.Success<typeof makeAllowRules>
>()("AllowRules") {
  static readonly layer = Layer.effect(AllowRules, makeAllowRules);
}
