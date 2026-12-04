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

const originPattern =
  /^(?<scheme>https?):\/\/(?<host>[a-z0-9.-]+)(?::(?<port>[1-9]\d{0,4}))?$/u;

const octet = String.raw`(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)`;

const ipv4Address = new RegExp(`^${octet}(?:\\.${octet}){3}$`, "u");

const labelEnd = String.raw`(?:[a-z0-9-]{0,61}[a-z0-9])?`;

const label = String.raw`[a-z0-9]${labelEnd}`;

const topLabel = String.raw`[a-z]${labelEnd}`;

const hostName = new RegExp(`^(?:${label}\\.)*${topLabel}$`, "u");

const privateAddress =
  /^(?:127\.0\.0\.1|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})$/u;

const localName = /^(?:localhost|[a-z0-9-]+\.local)$/u;

const largestPort = 65_535;

const defaultPorts: Readonly<Record<string, string>> = {
  http: "80",
  https: "443",
};

const isValidHost = (host: string) =>
  ipv4Address.test(host) || hostName.test(host);

const isLocalHost = (host: string) =>
  localName.test(host) || privateAddress.test(host);

const isInstanceOrigin = (url: string) => {
  const groups = originPattern.exec(url)?.groups;
  if (groups?.scheme === undefined || groups.host === undefined) {
    return false;
  }
  const { scheme, host, port } = groups;
  return (
    isValidHost(host) &&
    (port === undefined ||
      (Number(port) <= largestPort && port !== defaultPorts[scheme])) &&
    (scheme === "https" || isLocalHost(host))
  );
};

export const InstanceUrlSchema = Schema.String.pipe(
  Schema.check(
    Schema.makeFilter((url: string) =>
      isInstanceOrigin(url)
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
