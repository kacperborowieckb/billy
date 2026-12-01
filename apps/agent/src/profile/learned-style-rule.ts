import type { ProfileEntry } from "./profile.ts";

export const isLearnedStyleRule = ({
  kind,
  source,
}: Pick<ProfileEntry, "kind" | "source">) =>
  kind === "style_rule" && source === "agent";

export const learnedStyleRuleCountOf = (entries: readonly ProfileEntry[]) =>
  entries.filter(isLearnedStyleRule).length;
