import { Schema } from "effect";

export const detailLevels = ["brief", "normal", "detailed"] as const;

export const DetailLevelSchema = Schema.Literals(detailLevels);

export type DetailLevel = typeof DetailLevelSchema.Type;

export const defaultDetailLevel: DetailLevel = "normal";

export const detailLevelMeanings: Readonly<Record<DetailLevel, string>> = {
  brief: "Say only the result, in as few words as you can.",
  normal: "Write one short sentence by default.",
  detailed:
    "Say the result first. Then add the reason, the options, and what you suggest, in a few plain sentences.",
};
