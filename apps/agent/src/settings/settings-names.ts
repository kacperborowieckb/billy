import { Option, Schema } from "effect";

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
  `${settingsToolName} with op ${op}`;

export const setTimeZoneCall = `${settingsWith("time_zone")} and the IANA time zone name as timeZone`;

export interface SettingsCall {
  readonly toolName: string;
  readonly input: unknown;
}

const decodeSentInput = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Json)
);

export const sentCallOf = ({
  name,
  input,
}: {
  readonly name: string;
  readonly input: string;
}): SettingsCall => ({
  toolName: name,
  input: Option.getOrUndefined(decodeSentInput(input)),
});

const opOfCall = ({ toolName, input }: SettingsCall) =>
  toolName === settingsToolName ? settingOpOf(input) : undefined;

export const isSettingsCallOf = (op: SettingOp, call: SettingsCall) =>
  opOfCall(call) === op;

export const callNameOf = (call: SettingsCall) => {
  const op = opOfCall(call);
  return op === undefined ? call.toolName : `${call.toolName} (op ${op})`;
};

export const storedCallNameOf = ({
  toolName,
  frozenInput,
}: {
  readonly toolName: string;
  readonly frozenInput: unknown;
}) => callNameOf({ toolName, input: frozenInput });

export const meteredSettingOf = (op: SettingOp) => `${settingsToolName}.${op}`;

export const meteredNameOf = (call: SettingsCall) => {
  const op = opOfCall(call);
  return op === undefined ? call.toolName : meteredSettingOf(op);
};
