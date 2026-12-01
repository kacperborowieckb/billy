import type { ProfileEntry } from "./profile.ts";

export const isStyleRule = ({ kind }: Pick<ProfileEntry, "kind">) =>
  kind === "style_rule";

export const isLearnedStyleRule = (
  entry: Pick<ProfileEntry, "kind" | "source">
) => isStyleRule(entry) && entry.source === "agent";

export const learnedStyleRuleCountOf = (entries: readonly ProfileEntry[]) =>
  entries.filter(isLearnedStyleRule).length;
