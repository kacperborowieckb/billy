import { Data } from "effect";

export class LearnedStyleRulesFull extends Data.TaggedError(
  "LearnedStyleRulesFull"
)<{
  readonly learnedStyleRules: number;
  readonly learnedStyleRuleLimit: number;
}> {}
