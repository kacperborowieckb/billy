import assert from "node:assert/strict";
import { test } from "node:test";

import { Option, Schema } from "effect";

import {
  clientFrameOfText,
  clientFrameText,
  deviceAuthorizationOf,
  deviceCredentialOfAuthorization,
  serverFrameOfText,
  serverFrameText,
  socketUrlOf,
} from "../src/device-socket.ts";
import {
  DeviceListAnswerSchema,
  RevokeDeviceAnswerSchema,
  RevokeDeviceRequestSchema,
} from "../src/devices.ts";
import {
  DeviceIdSchema,
  DeviceSecretSchema,
  InstanceUrlSchema,
  PairAnswerSchema,
  PairingCodeSchema,
  PairRequestSchema,
  pairingLinkOf,
  pairingTargetOfLink,
} from "../src/pairing.ts";
import { TranscriptRevisionSchema } from "../src/transcript.ts";

const code = PairingCodeSchema.make("0123456789abcdefghjk");
const instanceUrl = InstanceUrlSchema.make("https://billy.example.com");
const deviceId = DeviceIdSchema.make("AAAAAAAAAAAAAAAAAAAA_-");
const deviceSecret = DeviceSecretSchema.make("s".repeat(43));

test("a pairing link carries the Instance URL and the code, and reads back", () => {
  const link = pairingLinkOf({ instanceUrl, code });

  assert.equal(
    link,
    "billy://pair?instance=https%3A%2F%2Fbilly.example.com&code=0123456789abcdefghjk"
  );
  assert.deepEqual(
    pairingTargetOfLink(link),
    Option.some({ instanceUrl, code })
  );
});

test("a link with a bad code, a URL with a path, or another scheme reads as nothing", () => {
  for (const link of [
    "billy://pair?instance=https%3A%2F%2Fbilly.example.com&code=SHORT",
    "billy://pair?instance=https%3A%2F%2Fbilly.example.com%2Fpath&code=0123456789abcdefghjk",
    "billy://pair?instance=javascript%3Aalert(1)&code=0123456789abcdefghjk",
    "billy://pair?instance=http%3A%2F%2Fbilly.example.com&code=0123456789abcdefghjk",
    "billy://pair?instance=%E0%A4%A&code=0123456789abcdefghjk",
    "https://billy.example.com/pair?code=0123456789abcdefghjk",
    "0123456789abcdefghjk",
  ]) {
    assert.equal(Option.isNone(pairingTargetOfLink(link)), true, link);
  }
});

test("an http Instance URL is allowed only on this machine or a private network", () => {
  const decode = Schema.decodeUnknownOption(InstanceUrlSchema);

  for (const local of [
    "http://localhost:8787",
    "http://127.0.0.1:8787",
    "http://192.168.1.20:8787",
    "http://10.0.0.5",
    "http://172.20.1.2:8787",
    "http://studio.local:8787",
  ]) {
    assert.equal(Option.isSome(decode(local)), true, local);
  }
  for (const remote of [
    "http://billy.example.com",
    "http://8.8.8.8",
    "http://172.32.0.1",
    "http://10.999.0.5",
    "https://billy.example.com:99999",
    "https://1.2.3",
    "https://10..0.1",
    "http://10.08.0.1",
    "https://example.123",
    "https://-billy.example.com",
    "https://example.0x123",
    "https://billy.example.1a",
  ]) {
    assert.equal(Option.isNone(decode(remote)), true, remote);
  }
  assert.equal(Option.isSome(decode("https://billy.example.com")), true);
});

test("each Instance URL that the schema accepts is a URL that the URL parser reads as the same origin", () => {
  const decode = Schema.decodeUnknownOption(InstanceUrlSchema);
  const hosts = [
    "billy.example.com",
    "example.0x123",
    "example.123",
    "1.2.3.4",
    "1.2.3",
    "10..0.1",
    "10.08.0.1",
    "256.1.1.1",
    "0x7f.0.0.1",
    "a-.example.com",
    "localhost",
    "studio.local",
    "xn--bcher-kva.example",
    "example.c0m",
  ];
  for (const host of hosts) {
    for (const url of [
      `https://${host}`,
      `https://${host}:8443`,
      `https://${host}:08443`,
      `https://${host}:443`,
      `https://${host}:99999`,
      `http://${host}:80`,
      `https://${host.toUpperCase()}`,
    ]) {
      if (Option.isSome(decode(url))) {
        assert.equal(URL.canParse(url), true, url);
        assert.equal(new URL(url).origin, url, url);
      }
    }
  }
});

test("a pair request needs a valid code and a device name of 1 to 64 characters", () => {
  const decode = Schema.decodeUnknownOption(PairRequestSchema);

  assert.equal(Option.isSome(decode({ code, deviceName: "iPhone" })), true);
  assert.equal(Option.isNone(decode({ code, deviceName: "" })), true);
  assert.equal(
    Option.isNone(decode({ code, deviceName: "x".repeat(65) })),
    true
  );
  assert.equal(
    Option.isNone(decode({ code: "wrong", deviceName: "iPhone" })),
    true
  );
});

test("a pair answer is a paired device or a refusal", () => {
  const decode = Schema.decodeUnknownOption(PairAnswerSchema);

  assert.deepEqual(
    decode({ deviceId, deviceSecret }),
    Option.some({ deviceId, deviceSecret })
  );
  assert.deepEqual(
    decode({ refusal: "code_refused" }),
    Option.some({ refusal: "code_refused" })
  );
  assert.equal(Option.isNone(decode({ refusal: "other" })), true);
});

test("the device authorization carries the Device id and the secret, and reads back", () => {
  const authorization = deviceAuthorizationOf({ deviceId, deviceSecret });

  assert.equal(authorization, `Bearer ${deviceId}.${deviceSecret}`);
  assert.deepEqual(
    deviceCredentialOfAuthorization(authorization),
    Option.some({ deviceId, deviceSecret })
  );
  for (const wrong of [
    `Bearer ${deviceSecret}`,
    `Bearer ${deviceId}.short`,
    `Basic ${deviceId}.${deviceSecret}`,
    null,
  ]) {
    assert.equal(
      Option.isNone(deviceCredentialOfAuthorization(wrong)),
      true,
      String(wrong)
    );
  }
});

test("the socket URL uses the WebSocket scheme of the Instance URL", () => {
  assert.equal(socketUrlOf(instanceUrl), "wss://billy.example.com/app/socket");
  assert.equal(
    socketUrlOf(InstanceUrlSchema.make("http://localhost:8787")),
    "ws://localhost:8787/app/socket"
  );
});

test("socket frames go to text and back", () => {
  const connected = { _tag: "Connected", deviceId } as const;

  assert.deepEqual(
    serverFrameOfText(serverFrameText(connected)),
    Option.some(connected)
  );
  assert.deepEqual(
    clientFrameOfText(clientFrameText({ _tag: "Ping" })),
    Option.some({ _tag: "Ping" })
  );
  assert.equal(Option.isNone(clientFrameOfText("{}")), true);
  assert.equal(Option.isNone(serverFrameOfText("not json")), true);
});

test("an app from before the transcript revision still reads the frames that carry it", () => {
  const transcriptRevision = TranscriptRevisionSchema.make("forget-1");
  const appBeforeRevision = Schema.decodeUnknownOption(
    Schema.fromJsonString(
      Schema.Union([
        Schema.TaggedStruct("Connected", {
          deviceId: DeviceIdSchema,
          earlierMessagesInTelegram: Schema.optionalKey(Schema.Boolean),
        }),
        Schema.TaggedStruct("TranscriptChanged", {}),
      ])
    )
  );

  assert.deepEqual(
    appBeforeRevision(
      serverFrameText({ _tag: "Connected", deviceId, transcriptRevision })
    ),
    Option.some({ _tag: "Connected", deviceId })
  );
  assert.deepEqual(
    appBeforeRevision(
      serverFrameText({ _tag: "TranscriptChanged", transcriptRevision })
    ),
    Option.some({ _tag: "TranscriptChanged" })
  );
  assert.deepEqual(
    serverFrameOfText(
      serverFrameText({ _tag: "TranscriptChanged", transcriptRevision })
    ),
    Option.some({ _tag: "TranscriptChanged", transcriptRevision })
  );
});

test("the DeviceRevoked frame goes to text and back", () => {
  assert.deepEqual(
    serverFrameOfText(serverFrameText({ _tag: "DeviceRevoked" })),
    Option.some({ _tag: "DeviceRevoked" })
  );
});

test("a device list and a revoke answer read back, and a revoke needs a Device id", () => {
  const listed = {
    devices: [
      {
        deviceId,
        deviceName: "iPhone",
        pairedAt: "2026-12-04T10:00:00.000Z",
        thisDevice: true,
      },
    ],
  };
  assert.deepEqual(
    Schema.decodeUnknownOption(DeviceListAnswerSchema)(listed),
    Option.some(listed)
  );
  assert.deepEqual(
    Schema.decodeUnknownOption(RevokeDeviceAnswerSchema)({ revoked: deviceId }),
    Option.some({ revoked: deviceId })
  );
  assert.deepEqual(
    Schema.decodeUnknownOption(RevokeDeviceAnswerSchema)({
      refusal: "no_such_device",
    }),
    Option.some({ refusal: "no_such_device" })
  );
  assert.equal(
    Option.isNone(
      Schema.decodeUnknownOption(RevokeDeviceRequestSchema)({ deviceId: "x" })
    ),
    true
  );
});
