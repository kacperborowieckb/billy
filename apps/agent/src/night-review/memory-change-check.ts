import type { Effect, Option } from "effect";

import type { OwnerMessageEvent } from "../personal-agent/inbox.ts";
import type { NightReviewChange } from "./night-review-store.ts";

export interface MessageInReview {
  readonly event: OwnerMessageEvent;
  readonly turnEventId: string;
}

export interface MemoryInReview {
  readonly messages: ReadonlyMap<string, MessageInReview>;
}

export type MadeChange = Omit<NightReviewChange, "runEventId" | "kind">;

export type ChangeAttempt<E, R> = Effect.Effect<
  Option.Option<MadeChange>,
  E,
  R
>;
