import {
  pairingCodeLifetimeMinutes,
  PairRequestSchema,
} from "@repo/contracts/pairing";
import type { PairedDevice, PairRefusal } from "@repo/contracts/pairing";
import { Clock, DateTime, Duration, Effect, Option, Schema } from "effect";

import { Directory } from "../directory/directory.ts";
import { OwnerIdSchema } from "../owner-id.ts";
import { deviceIdHeader } from "../personal-agent/device-socket.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { clientAddressOf, isOverLimit } from "./client-limits.ts";
import { authorizeDevice } from "./device-authorization.ts";
import { newDeviceCredential, newPairingCode } from "./device-credentials.ts";
import { AddPairingCodeRequestSchema } from "./operator-contract.ts";
import type { PairingCodeResponse } from "./operator-contract.ts";
import { recordRefusal } from "./refusal-metric.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

const json = (status: number, body: unknown) => Response.json(body, { status });

const refusePairing = (status: number, refusal: PairRefusal["refusal"]) =>
  json(status, { refusal } satisfies PairRefusal);

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

export const handleAddPairingCode = Effect.fnUntraced(
  function* handleAddPairingCode(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(AddPairingCodeRequestSchema)),
      Effect.option
    );
    if (body._tag === "None") {
      return json(400, { error: "Send a JSON body with an ownerId." });
    }
    const ownerId = OwnerIdSchema.make(body.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return json(404, { error: "The Directory has no such Owner." });
    }
    const code = yield* newPairingCode;
    const now = yield* DateTime.now;
    const expiresAt = DateTime.formatIso(
      DateTime.addDuration(now, Duration.minutes(pairingCodeLifetimeMinutes))
    );
    yield* directory.addPairingCode({
      ownerId,
      codeHash: yield* sha256Hex(code),
      now: DateTime.formatIso(now),
      expiresAt,
    });
    return json(201, { code, expiresAt } satisfies PairingCodeResponse);
  }
);

export const handlePairDevice = Effect.fnUntraced(function* handlePairDevice(
  request: Request,
  env: Env
) {
  const startedAt = yield* Clock.currentTimeMillis;
  const limiter = env.PAIRING_RATE_LIMIT;
  if (
    yield* isOverLimit(limiter, `ip:${clientAddressOf(request)}`, startedAt)
  ) {
    return refusePairing(429, "too_many_attempts");
  }
  const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(PairRequestSchema)),
    Effect.option
  );
  if (Option.isNone(body)) {
    return refusePairing(400, "invalid_request");
  }
  const codeHash = yield* sha256Hex(body.value.code);
  if (yield* isOverLimit(limiter, `code:${codeHash}`, startedAt)) {
    return refusePairing(429, "too_many_attempts");
  }
  const credential = yield* newDeviceCredential;
  const directory = yield* Directory;
  const owner = yield* directory.pairDevice({
    codeHash,
    now: yield* nowIso,
    device: {
      deviceId: credential.deviceId,
      secretHash: yield* sha256Hex(credential.deviceSecret),
      deviceName: body.value.deviceName,
    },
  });
  if (Option.isNone(owner)) {
    yield* recordRefusal("pairing_code_refused", undefined, startedAt);
    return refusePairing(401, "code_refused");
  }
  return json(201, credential satisfies PairedDevice);
});

const withDeviceHeader = (request: Request, deviceId: string) => {
  const headers = new Headers(request.headers);
  headers.delete("Authorization");
  headers.set(deviceIdHeader, deviceId);
  return new Request(request, { headers });
};

export const handleDeviceSocket = Effect.fnUntraced(
  function* handleDeviceSocket(request: Request, env: Env) {
    const startedAt = yield* Clock.currentTimeMillis;
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Open a WebSocket.", { status: 426 });
    }
    const device = yield* authorizeDevice(
      request,
      { limiter: env.DEVICE_SOCKET_RATE_LIMIT, keyPrefix: "" },
      startedAt
    );
    if (device._tag === "Refused") {
      return new Response(null, { status: device.status });
    }
    const personalAgent = yield* Effect.tryPromise(() =>
      personalAgentFor(env.PERSONAL_AGENT, device.ownerId)
    );
    return yield* Effect.tryPromise(() =>
      personalAgent.fetch(withDeviceHeader(request, device.deviceId))
    );
  }
);
