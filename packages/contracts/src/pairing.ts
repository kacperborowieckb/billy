import { Schema, SchemaTransformation } from "effect";

export const pairPath = "/app/pair";

export const pairingCodeLifetimeMinutes = 10;

export const pairingCodeAlphabet = "0123456789abcdefghjkmnpqrstvwxyz";

export const pairingCodeLength = 20;

export const PairingCodeSchema = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(
      new RegExp(`^[${pairingCodeAlphabet}]{${pairingCodeLength}}$`, "u")
    )
  ),
  Schema.brand("PairingCode")
);

export type PairingCode = typeof PairingCodeSchema.Type;

const secureOrigin = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/u;

const localOrigin =
  /^http:\/\/(?:localhost|127\.0\.0\.1|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|[A-Za-z0-9-]+\.local)(?::\d{1,5})?$/u;

export const InstanceUrlSchema = Schema.String.pipe(
  Schema.check(
    Schema.makeFilter((url: string) =>
      secureOrigin.test(url) || localOrigin.test(url)
        ? undefined
        : "an https origin, or an http origin on this machine or a private network"
    )
  ),
  Schema.brand("InstanceUrl")
);

export type InstanceUrl = typeof InstanceUrlSchema.Type;

export const PairingTargetSchema = Schema.Struct({
  instanceUrl: InstanceUrlSchema,
  code: PairingCodeSchema,
});

export type PairingTarget = typeof PairingTargetSchema.Type;

const pairingLinkPrefix = "billy://pair?";

const pairingLinkPattern =
  /^billy:\/\/pair\?instance=(?<instance>[^&]+)&code=(?<code>[^&]+)$/u;

const decodedOrEmpty = (component: string) => {
  try {
    return decodeURIComponent(component);
  } catch {
    return "";
  }
};

const linkPartsOf = (link: string) => {
  const groups = pairingLinkPattern.exec(link)?.groups;
  return {
    instanceUrl: decodedOrEmpty(groups?.instance ?? ""),
    code: groups?.code ?? "",
  };
};

export const PairingLinkSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(pairingLinkPattern)),
  Schema.decodeTo(
    PairingTargetSchema,
    SchemaTransformation.transform({
      decode: linkPartsOf,
      encode: ({ instanceUrl, code }) =>
        `${pairingLinkPrefix}instance=${encodeURIComponent(instanceUrl)}&code=${code}`,
    })
  )
);

export const pairingLinkOf = Schema.encodeSync(PairingLinkSchema);

export const pairingTargetOfLink =
  Schema.decodeUnknownOption(PairingLinkSchema);

export const DeviceIdSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9_-]{22}$/u)),
  Schema.brand("DeviceId")
);

export type DeviceId = typeof DeviceIdSchema.Type;

export const DeviceSecretSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/u)),
  Schema.brand("DeviceSecret")
);

export type DeviceSecret = typeof DeviceSecretSchema.Type;

export const deviceNameMaxLength = 64;

export const PairRequestSchema = Schema.Struct({
  code: PairingCodeSchema,
  deviceName: Schema.String.pipe(
    Schema.check(Schema.isMinLength(1), Schema.isMaxLength(deviceNameMaxLength))
  ),
});

export type PairRequest = typeof PairRequestSchema.Type;

export const PairedDeviceSchema = Schema.Struct({
  deviceId: DeviceIdSchema,
  deviceSecret: DeviceSecretSchema,
});

export type PairedDevice = typeof PairedDeviceSchema.Type;

export const pairRefusals = [
  "invalid_request",
  "code_refused",
  "too_many_attempts",
] as const;

export const PairRefusalSchema = Schema.Struct({
  refusal: Schema.Literals(pairRefusals),
});

export type PairRefusal = typeof PairRefusalSchema.Type;

export const PairAnswerSchema = Schema.Union([
  PairedDeviceSchema,
  PairRefusalSchema,
]);

export type PairAnswer = typeof PairAnswerSchema.Type;
