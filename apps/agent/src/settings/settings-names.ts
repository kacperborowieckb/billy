import { Option, Schema } from "effect";

import type { NamedCall } from "../run-tools/call-names.ts";
import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const settingsToolName = "settings";

export const settingOps = [
  "time_zone",
  "quiet_hours",
  "message_budget",
  "identity_preset",
  "detail_level",
  "mutes",
  "own_work",
  "brief",
] as const;

export type SettingOp = (typeof settingOps)[number];

export const SettingOpSchema = Schema.Literals(settingOps);

const decodeSettingInput = Schema.decodeUnknownOption(
  Schema.Struct({ op: SettingOpSchema })
);

export const settingOpOf = (input: unknown): SettingOp | undefined =>
  decodeSettingInput(input).pipe(
    Option.map(({ op }) => op),
    Option.getOrUndefined
  );

export const settingsWith = (op: SettingOp) =>
  operationText(settingsToolName, op);

export const setTimeZoneCall = `${settingsWith("time_zone")} and the IANA time zone name as timeZone`;

export const isSettingsCallOf = (
  op: SettingOp,
  { toolName, input }: NamedCall
) => toolName === settingsToolName && settingOpOf(input) === op;

export const meteredSettingOf = (op: SettingOp) =>
  operationKeyOf(settingsToolName, op);
