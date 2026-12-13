import type { Effect, Option } from "effect";

import type { Note } from "../notes/notes.ts";
import type { OwnerMessageEvent } from "../personal-agent/inbox.ts";
import type { ProfileEntry } from "../profile/profile.ts";
import type { NightReviewChange } from "./night-review-store.ts";

export interface MessageInReview {
  readonly event: OwnerMessageEvent;
  readonly turnEventId: string;
}

export interface NoteComparison {
  readonly note: string;
  readonly similarNotes: readonly string[];
}

export interface MemoryInReview {
  readonly messages: ReadonlyMap<string, MessageInReview>;
  readonly notes: ReadonlyMap<string, Note>;
  readonly noteComparisons: readonly NoteComparison[];
  readonly openLoops: ReadonlyMap<string, Note>;
  readonly profileFacts: ReadonlyMap<string, ProfileEntry>;
}

export type MadeChange = Omit<NightReviewChange, "runEventId" | "kind">;

export type ChangeAttempt<E, R> = Effect.Effect<
  Option.Option<MadeChange>,
  E,
  R
>;
