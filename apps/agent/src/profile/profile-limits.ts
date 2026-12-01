import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ProfileLimits } from "./profile.ts";

export const profileLimitsOf = ({
  maxProfileCharacters,
  maxLearnedStyleRules,
}: BehaviorConfig): ProfileLimits => ({
  characters: maxProfileCharacters,
  learnedStyleRules: maxLearnedStyleRules,
});
