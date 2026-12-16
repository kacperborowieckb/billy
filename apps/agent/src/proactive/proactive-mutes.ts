import { Effect, Schema } from "effect";

import type { proactiveMuteChanges } from "../personal-agent/storage-values.ts";

export const ProactiveMutesSchema = Schema.Struct({
  openLoopIds: Schema.Array(Schema.String),
  kinds: Schema.Array(Schema.String),
  goalPlanIds: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
});

export type ProactiveMutes = typeof ProactiveMutesSchema.Type;

export const noProactiveMutes: ProactiveMutes = {
  openLoopIds: [],
  kinds: [],
  goalPlanIds: [],
};

export const normalizeKind = (kind: string) => kind.trim().toLowerCase();

interface MutableOpenLoop {
  readonly noteId: string;
  readonly openLoop: { readonly kind: string } | undefined;
}

export const isMuted = (mutes: ProactiveMutes, note: MutableOpenLoop) =>
  mutes.openLoopIds.includes(note.noteId) ||
  (note.openLoop !== undefined &&
    mutes.kinds.includes(normalizeKind(note.openLoop.kind)));

const union = (current: readonly string[], added: readonly string[]) => [
  ...new Set([...current, ...added]),
];

const without = (current: readonly string[], removed: readonly string[]) =>
  current.filter((value) => !removed.includes(value));

export const withMutes = (
  mutes: ProactiveMutes,
  targets: ProactiveMutes
): ProactiveMutes => ({
  openLoopIds: union(mutes.openLoopIds, targets.openLoopIds),
  kinds: union(mutes.kinds, targets.kinds.map(normalizeKind)),
  goalPlanIds: union(mutes.goalPlanIds, targets.goalPlanIds),
});

export const withoutMutes = (
  mutes: ProactiveMutes,
  targets: ProactiveMutes
): ProactiveMutes => ({
  openLoopIds: without(mutes.openLoopIds, targets.openLoopIds),
  kinds: without(mutes.kinds, targets.kinds.map(normalizeKind)),
  goalPlanIds: without(mutes.goalPlanIds, targets.goalPlanIds),
});

const sameValues = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((value) => right.includes(value));

export const sameMutes = (left: ProactiveMutes, right: ProactiveMutes) =>
  sameValues(left.openLoopIds, right.openLoopIds) &&
  sameValues(left.kinds, right.kinds) &&
  sameValues(left.goalPlanIds, right.goalPlanIds);

export interface ProactiveMutesChange {
  readonly mutes: ProactiveMutes;
  readonly changed: boolean;
}

export interface ProactiveMuteChange {
  readonly change: (typeof proactiveMuteChanges)[number];
  readonly targets: ProactiveMutes;
}
