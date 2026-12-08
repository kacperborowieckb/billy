import { and, asc, eq } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";

import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { profileEntries } from "../personal-agent/storage-schema.ts";
import type {
  profileEntryKinds,
  profileEntrySources,
} from "../personal-agent/storage-values.ts";
import {
  isLearnedStyleRule,
  isStyleRule,
  learnedStyleRuleCountOf,
} from "./learned-style-rule.ts";
import { ProfileFull } from "./profile-full.ts";
import type { AppliedStyleChange, StyleChange } from "./style-change.ts";
import { StyleChangesRefused } from "./style-changes-refused.ts";
import { UnknownProfileEntry } from "./unknown-profile-entry.ts";

export type ProfileEntryKind = (typeof profileEntryKinds)[number];

export type ProfileEntrySource = (typeof profileEntrySources)[number];

export interface ProfileLimits {
  readonly characters: number;
  readonly learnedStyleRules: number;
}

export interface ProfileEntry {
  readonly entryId: string;
  readonly kind: ProfileEntryKind;
  readonly source: ProfileEntrySource;
  readonly text: string;
  readonly addedAt: string;
  readonly sourceEventId: string;
}

export interface AddRequest {
  readonly kind: ProfileEntryKind;
  readonly source: ProfileEntrySource;
  readonly text: string;
  readonly eventId: string;
  readonly limits: ProfileLimits;
}

export interface StyleChangesRequest {
  readonly changes: readonly StyleChange[];
  readonly eventId: string;
  readonly limits: ProfileLimits;
}

export interface AppliedStyleChanges {
  readonly changes: readonly AppliedStyleChange[];
  readonly styleRulesBefore: readonly ProfileEntry[];
  readonly styleRulesAfter: readonly ProfileEntry[];
}

export interface StyleRulesRestore {
  readonly removedAgain: readonly string[];
  readonly putBack: readonly Omit<ProfileEntry, "kind" | "sourceEventId">[];
  readonly styleRuleIdsAfter: readonly string[];
  readonly eventId: string;
}

export interface ProfileEntryUndo {
  readonly change: "added" | "removed";
  readonly entry: Omit<ProfileEntry, "kind">;
}

export interface ProfileEntryRestore extends ProfileEntryUndo {
  readonly eventId: string;
  readonly limits: ProfileLimits;
}

export interface RemoveRequest {
  readonly entryId: string;
  readonly eventId: string;
}

export interface Addition {
  readonly entry: ProfileEntry;
  readonly alreadyKept: boolean;
  readonly charactersUsed: number;
}

const toProfileEntry = (
  row: typeof profileEntries.$inferSelect
): ProfileEntry => ({
  entryId: row.entryId,
  kind: row.kind,
  source: row.source,
  text: row.text,
  addedAt: row.addedAt,
  sourceEventId: row.sourceEventId,
});

export const charactersUsedBy = (entries: readonly ProfileEntry[]) =>
  entries.reduce((total, entry) => total + entry.text.length, 0);

const appliedAs = (
  change: AppliedStyleChange["change"],
  { entryId, source, text }: ProfileEntry
): AppliedStyleChange => ({ change, entryId, source, text });

const limitBrokenBy = (
  before: readonly ProfileEntry[],
  after: readonly ProfileEntry[],
  limits: ProfileLimits
) => {
  const learned = learnedStyleRuleCountOf(after);
  if (
    learned > limits.learnedStyleRules &&
    learned > learnedStyleRuleCountOf(before)
  ) {
    return "too_many_learned_rules" as const;
  }
  const characters = charactersUsedBy(after);
  return characters > limits.characters && characters > charactersUsedBy(before)
    ? ("profile_full" as const)
    : undefined;
};

const makeProfile = Effect.fnUntraced(function* makeProfile(ownerId: OwnerId) {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;

  const read = database
    .select()
    .from(profileEntries)
    .where(eq(profileEntries.ownerId, ownerId))
    .orderBy(asc(profileEntries.addedAt), asc(profileEntries.entryId))
    .pipe(Effect.map((rows) => rows.map(toProfileEntry)));

  const writeRemove = Effect.fnUntraced(function* writeRemove({
    entryId,
    eventId,
  }: RemoveRequest) {
    const [row] = yield* database
      .delete(profileEntries)
      .where(
        and(
          eq(profileEntries.ownerId, ownerId),
          eq(profileEntries.entryId, entryId)
        )
      )
      .returning();
    if (row === undefined) {
      return yield* new UnknownProfileEntry({ entryId });
    }
    yield* journal.append({
      _tag: "ProfileEntryRemoved",
      eventId,
      entryId,
    });
    return toProfileEntry(row);
  });

  const writeNewEntry = Effect.fnUntraced(function* writeNewEntry({
    kind,
    source,
    text,
    eventId,
  }: AddRequest) {
    const [row] = yield* database
      .insert(profileEntries)
      .values({
        entryId: crypto.randomUUID(),
        ownerId,
        kind,
        source,
        text,
        sourceEventId: eventId,
        addedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .returning();
    if (row === undefined) {
      return yield* Effect.die("The Profile entry is not written");
    }
    yield* journal.append({
      _tag: "ProfileEntryAdded",
      eventId,
      entryId: row.entryId,
      kind,
    });
    return toProfileEntry(row);
  });

  const writeAdd = Effect.fnUntraced(function* writeAdd(request: AddRequest) {
    const { kind, text, limits } = request;
    const current = yield* read;
    const existing = current.find(
      (entry) => entry.kind === kind && entry.text === text
    );
    const charactersUsed = charactersUsedBy(current);
    if (existing !== undefined) {
      return {
        entry: existing,
        alreadyKept: true,
        charactersUsed,
      } satisfies Addition;
    }
    if (charactersUsed + text.length > limits.characters) {
      return yield* new ProfileFull({
        charactersUsed,
        characterLimit: limits.characters,
      });
    }
    return {
      entry: yield* writeNewEntry(request),
      alreadyKept: false,
      charactersUsed: charactersUsed + text.length,
    } satisfies Addition;
  });

  const keepStyleRule = Effect.fnUntraced(function* keepStyleRule(
    { text, source }: Pick<ProfileEntry, "source" | "text">,
    { eventId, limits }: StyleChangesRequest
  ) {
    const existing = (yield* read).find(
      (entry) => entry.kind === "style_rule" && entry.text === text
    );
    if (
      existing !== undefined &&
      !(isLearnedStyleRule(existing) && source === "owner")
    ) {
      return { entry: existing, written: false };
    }
    if (existing !== undefined) {
      yield* writeRemove({ entryId: existing.entryId, eventId });
    }
    const entry = yield* writeNewEntry({
      kind: "style_rule",
      source,
      text,
      eventId,
      limits,
    });
    return { entry, written: true };
  });

  const writeStyleChange = Effect.fnUntraced(function* writeStyleChange(
    change: StyleChange,
    request: StyleChangesRequest
  ) {
    if (change.action === "add") {
      const { entry, written } = yield* keepStyleRule(change, request);
      return written ? [appliedAs("added", entry)] : [];
    }
    const target = (yield* read).find(
      (entry) => entry.kind === "style_rule" && entry.entryId === change.id
    );
    if (target === undefined) {
      return yield* new StyleChangesRefused({ refusal: "unknown_rule" });
    }
    const removal = { entryId: target.entryId, eventId: request.eventId };
    if (change.action === "remove") {
      yield* writeRemove(removal);
      return [appliedAs("removed", target)];
    }
    if (target.source === "owner" && change.source === "agent") {
      return yield* new StyleChangesRefused({ refusal: "owner_rule" });
    }
    if (target.text === change.text && target.source === change.source) {
      return [];
    }
    yield* writeRemove(removal);
    const { entry } = yield* keepStyleRule(change, request);
    return [
      { ...appliedAs("replaced", entry), replacedEntryId: target.entryId },
    ];
  });

  const writeStyleChanges = Effect.fnUntraced(function* writeStyleChanges(
    request: StyleChangesRequest
  ) {
    const before = yield* read;
    const applied = yield* Effect.forEach(
      request.changes,
      (change) => writeStyleChange(change, request),
      { concurrency: 1 }
    );
    const refusal = limitBrokenBy(before, yield* read, request.limits);
    if (refusal !== undefined) {
      return yield* new StyleChangesRefused({ refusal });
    }
    return {
      changes: applied.flat(),
      styleRulesBefore: before.filter(isStyleRule),
      styleRulesAfter: (yield* read).filter(isStyleRule),
    } satisfies AppliedStyleChanges;
  });

  const areStyleRulesUnchanged = Effect.fnUntraced(
    function* areStyleRulesUnchanged(styleRuleIdsAfter: readonly string[]) {
      const current = (yield* read).filter(isStyleRule);
      return (
        current.length === styleRuleIdsAfter.length &&
        current.every(({ entryId }) => styleRuleIdsAfter.includes(entryId))
      );
    }
  );

  const insertAgain = Effect.fnUntraced(function* insertAgain(
    entry: Omit<ProfileEntry, "kind">,
    kind: ProfileEntryKind,
    eventId: string
  ) {
    yield* database.insert(profileEntries).values({
      entryId: entry.entryId,
      ownerId,
      kind,
      source: entry.source,
      text: entry.text,
      sourceEventId: entry.sourceEventId,
      addedAt: entry.addedAt,
    });
    yield* journal.append({
      _tag: "ProfileEntryAdded",
      eventId,
      entryId: entry.entryId,
      kind,
    });
  });

  const isFactUnchanged = Effect.fnUntraced(function* isFactUnchanged({
    change,
    entry,
  }: ProfileEntryUndo) {
    const current = yield* read;
    return change === "added"
      ? current.some(({ entryId }) => entryId === entry.entryId)
      : !current.some(
          ({ kind, text }) => kind === "fact" && text === entry.text
        );
  });

  const writeFactRestore = Effect.fnUntraced(function* writeFactRestore(
    request: ProfileEntryRestore
  ) {
    const { change, entry, eventId, limits } = request;
    if (!(yield* isFactUnchanged(request))) {
      return false;
    }
    if (change === "added") {
      yield* writeRemove({ entryId: entry.entryId, eventId });
      return true;
    }
    const charactersUsed = charactersUsedBy(yield* read);
    if (charactersUsed + entry.text.length > limits.characters) {
      return yield* new ProfileFull({
        charactersUsed,
        characterLimit: limits.characters,
      });
    }
    yield* insertAgain(entry, "fact", eventId);
    return true;
  });

  const writeStyleRulesRestore = Effect.fnUntraced(
    function* writeStyleRulesRestore({
      removedAgain,
      putBack,
      styleRuleIdsAfter,
      eventId,
    }: StyleRulesRestore) {
      if (!(yield* areStyleRulesUnchanged(styleRuleIdsAfter))) {
        return false;
      }
      yield* Effect.forEach(
        removedAgain,
        (entryId) => writeRemove({ entryId, eventId }),
        { discard: true }
      );
      yield* Effect.forEach(
        putBack,
        (entry) =>
          insertAgain(
            { ...entry, sourceEventId: eventId },
            "style_rule",
            eventId
          ),
        { discard: true }
      );
      return true;
    }
  );

  const add = (request: AddRequest) =>
    database.transaction(() => writeAdd(request));

  const remove = (request: RemoveRequest) =>
    database.transaction(() => writeRemove(request));

  const applyStyleChanges = (request: StyleChangesRequest) =>
    database.transaction(() => writeStyleChanges(request));

  const restoreStyleRulesIfUnchanged = (request: StyleRulesRestore) =>
    database.transaction(() => writeStyleRulesRestore(request));

  const restoreFactIfUnchanged = (request: ProfileEntryRestore) =>
    database.transaction(() => writeFactRestore(request));

  return {
    read,
    isFactUnchanged,
    restoreFactIfUnchanged,
    add,
    remove,
    applyStyleChanges,
    areStyleRulesUnchanged,
    restoreStyleRulesIfUnchanged,
  };
});

export class Profile extends Context.Service<
  Profile,
  Effect.Success<ReturnType<typeof makeProfile>>
>()("Profile") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(Profile, makeProfile(ownerId));
}
