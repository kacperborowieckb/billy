import { Data } from "effect";

export type StyleRefusal =
  | "unknown_rule"
  | "owner_rule"
  | "too_many_learned_rules"
  | "profile_full";

export class StyleChangesRefused extends Data.TaggedError(
  "StyleChangesRefused"
)<{ readonly refusal: StyleRefusal }> {}
