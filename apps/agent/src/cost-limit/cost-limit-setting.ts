import { Schema } from "effect";

export const costLimitWindows = ["daily", "monthly"] as const;

export type CostLimitWindow = (typeof costLimitWindows)[number];

export const unlimited = "unlimited";

export const LimitSettingSchema = Schema.Union([
  Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0)),
  Schema.Literal(unlimited),
]);

export type LimitSetting = typeof LimitSettingSchema.Type;
