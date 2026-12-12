import { Schema, SchemaTransformation } from "effect";

import {
  PressAnsweredFrameSchema,
  PressApprovalFrameSchema,
  PressStoredFrameSchema,
  PressUndoFrameSchema,
  ShowApprovalDetailsFrameSchema,
} from "./approval.ts";
import {
  GrantsFrameSchema,
  ReadGrantsFrameSchema,
  RevokeGrantFrameSchema,
} from "./grants.ts";
import {
  DeviceIdSchema,
  InstanceUrlSchema,
  PairedDeviceSchema,
} from "./pairing.ts";
import type { InstanceUrl } from "./pairing.ts";
import {
  ProgressFrameSchema,
  ReadProgressFrameSchema,
} from "./routine-progress.ts";
import {
  DocumentFrameSchema,
  NoDocumentFrameSchema,
  PageFrameSchema,
  ReadDocumentFrameSchema,
  ReadAfterFrameSchema,
  ReadBeforeFrameSchema,
  ReadNewestFrameSchema,
  SendTextFrameSchema,
  TextStoredFrameSchema,
  TranscriptChangedFrameSchema,
  TranscriptRevisionSchema,
  TypingFrameSchema,
} from "./transcript.ts";

export const socketPath = "/app/socket";

export const socketUrlOf = (instanceUrl: InstanceUrl) =>
  `${instanceUrl.replace(/^http/u, "ws")}${socketPath}`;

export const DeviceCredentialSchema = PairedDeviceSchema;

export type DeviceCredential = typeof DeviceCredentialSchema.Type;

const authorizationPattern =
  /^Bearer (?<deviceId>[^.]+)\.(?<deviceSecret>[^.]+)$/u;

const credentialPartsOf = (authorization: string) => {
  const groups = authorizationPattern.exec(authorization)?.groups;
  return {
    deviceId: groups?.deviceId ?? "",
    deviceSecret: groups?.deviceSecret ?? "",
  };
};

export const DeviceAuthorizationSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(authorizationPattern)),
  Schema.decodeTo(
    DeviceCredentialSchema,
    SchemaTransformation.transform({
      decode: credentialPartsOf,
      encode: ({ deviceId, deviceSecret }) =>
        `Bearer ${deviceId}.${deviceSecret}`,
    })
  )
);

export const deviceAuthorizationOf = Schema.encodeSync(
  DeviceAuthorizationSchema
);

export const deviceCredentialOfAuthorization = Schema.decodeUnknownOption(
  DeviceAuthorizationSchema
);

export const PairingSchema = Schema.Struct({
  instanceUrl: InstanceUrlSchema,
  ...DeviceCredentialSchema.fields,
});

export type Pairing = typeof PairingSchema.Type;

export const ConnectedFrameSchema = Schema.TaggedStruct("Connected", {
  deviceId: DeviceIdSchema,
  earlierMessagesInTelegram: Schema.optionalKey(Schema.Boolean),
  transcriptRevision: Schema.optionalKey(TranscriptRevisionSchema),
});

export type ConnectedFrame = typeof ConnectedFrameSchema.Type;

export const PongFrameSchema = Schema.TaggedStruct("Pong", {});

export const DeviceRevokedFrameSchema = Schema.TaggedStruct(
  "DeviceRevoked",
  {}
);

export const deviceRevokedCloseCode = 4403;

export const ServerFrameSchema = Schema.Union([
  ConnectedFrameSchema,
  PongFrameSchema,
  DeviceRevokedFrameSchema,
  TextStoredFrameSchema,
  TranscriptChangedFrameSchema,
  TypingFrameSchema,
  PageFrameSchema,
  DocumentFrameSchema,
  NoDocumentFrameSchema,
  PressStoredFrameSchema,
  PressAnsweredFrameSchema,
  ProgressFrameSchema,
  GrantsFrameSchema,
]);

export type ServerFrame = typeof ServerFrameSchema.Type;

export const PingFrameSchema = Schema.TaggedStruct("Ping", {});

export const ClientFrameSchema = Schema.Union([
  PingFrameSchema,
  SendTextFrameSchema,
  ReadNewestFrameSchema,
  ReadBeforeFrameSchema,
  ReadAfterFrameSchema,
  ReadDocumentFrameSchema,
  PressApprovalFrameSchema,
  ShowApprovalDetailsFrameSchema,
  PressUndoFrameSchema,
  ReadProgressFrameSchema,
  ReadGrantsFrameSchema,
  RevokeGrantFrameSchema,
]);

export type ClientFrame = typeof ClientFrameSchema.Type;

const ServerFrameJsonSchema = Schema.fromJsonString(ServerFrameSchema);

const ClientFrameJsonSchema = Schema.fromJsonString(ClientFrameSchema);

export const serverFrameText = Schema.encodeSync(ServerFrameJsonSchema);

export const serverFrameOfText = Schema.decodeUnknownOption(
  ServerFrameJsonSchema
);

export const clientFrameText = Schema.encodeSync(ClientFrameJsonSchema);

export const clientFrameOfText = Schema.decodeUnknownOption(
  ClientFrameJsonSchema
);
