import { Schema } from "effect";

import { briefFields } from "./brief-setting.ts";
import { detailLevelFields } from "./detail-level-setting.ts";
import { identityPresetFields } from "./identity-preset-setting.ts";
import { messageBudgetFields } from "./message-budget-setting.ts";
import { mutesFields } from "./mutes-setting.ts";
import { ownWorkFields } from "./own-work-setting.ts";
import { quietHoursFields } from "./quiet-hours-setting.ts";
import { SettingOpSchema } from "./settings-names.ts";
import { timeZoneFields } from "./time-zone-setting.ts";

const valueFields = {
  ...timeZoneFields,
  ...quietHoursFields,
  ...messageBudgetFields,
  ...identityPresetFields,
  ...detailLevelFields,
  ...mutesFields,
  ...ownWorkFields,
  ...briefFields,
};

const refused = Schema.optionalKey(Schema.Never);

const everyFieldRefused = {
  timeZone: refused,
  start: refused,
  end: refused,
  sends: refused,
  preset: refused,
  detailLevel: refused,
  action: refused,
  scope: refused,
  openLoopIds: refused,
  kind: refused,
  goalPlanIds: refused,
  ownWork: refused,
  brief: refused,
  briefRepeat: refused,
  briefContent: refused,
  extraBriefAt: refused,
} satisfies Record<keyof typeof valueFields, typeof refused>;

export const SettingsInputSchema = Schema.Union([
  Schema.Struct({
    op: Schema.Literal("time_zone"),
    ...everyFieldRefused,
    ...timeZoneFields,
  }),
  Schema.Struct({
    op: Schema.Literal("quiet_hours"),
    ...everyFieldRefused,
    ...quietHoursFields,
  }),
  Schema.Struct({
    op: Schema.Literal("message_budget"),
    ...everyFieldRefused,
    ...messageBudgetFields,
  }),
  Schema.Struct({
    op: Schema.Literal("identity_preset"),
    ...everyFieldRefused,
    ...identityPresetFields,
  }),
  Schema.Struct({
    op: Schema.Literal("detail_level"),
    ...everyFieldRefused,
    ...detailLevelFields,
  }),
  Schema.Struct({
    op: Schema.Literal("mutes"),
    ...everyFieldRefused,
    ...mutesFields,
  }),
  Schema.Struct({
    op: Schema.Literal("own_work"),
    ...everyFieldRefused,
    ...ownWorkFields,
  }),
  Schema.Struct({
    op: Schema.Literal("brief"),
    ...everyFieldRefused,
    ...briefFields,
  }),
]);

export type SettingsInput = typeof SettingsInputSchema.Type;

export const ShownSettingsInputSchema = Schema.Struct({
  op: SettingOpSchema.pipe(Schema.annotate({ description: "Which setting." })),
  ...valueFields,
  timeZone: Schema.optionalKey(timeZoneFields.timeZone),
  preset: Schema.optionalKey(identityPresetFields.preset),
  detailLevel: Schema.optionalKey(detailLevelFields.detailLevel),
  action: Schema.optionalKey(mutesFields.action),
});
