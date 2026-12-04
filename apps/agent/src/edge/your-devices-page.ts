import { yourDevicesPagePath } from "@repo/contracts/devices";
import type { DeviceSummary } from "@repo/contracts/devices";
import { DeviceIdSchema } from "@repo/contracts/pairing";
import { Clock, DateTime, Duration, Effect, Option, Schema } from "effect";

import { Directory } from "../directory/directory.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { clientAddressOf, isOverLimit } from "./client-limits.ts";
import { closeDeviceSockets, deviceListOf } from "./device-management.ts";
import { ownerProofOf } from "./owner-proof.ts";
import type { OwnerProof } from "./owner-proof.ts";
import { escapeHtml, page } from "./pages.ts";
import { recordRefusal } from "./refusal-metric.ts";
import { loginParamsOf } from "./telegram-login.ts";

const revokeField = "revoke";

const usedProofLifetimeMinutes = 12;

const askAgain =
  "Open the Your devices button in your chat with Billy again. If it still fails, ask Billy for your devices once more.";

const refusedPage = () =>
  page(403, "This link did not work", `<p>${escapeHtml(askAgain)}</p>`);

const tooManyAttemptsPage = () =>
  page(
    429,
    "Too many attempts",
    "<p>Wait one minute, then open the Your devices button again.</p>"
  );

const pairedDate = ({ pairedAt }: DeviceSummary) =>
  escapeHtml(pairedAt.slice(0, "yyyy-mm-dd".length));

const hiddenFields = (proof: OwnerProof) =>
  proof.formFields
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`
    )
    .join("");

const revokeForm = (proof: OwnerProof, device: DeviceSummary) =>
  `<form method="post" action="${yourDevicesPagePath}">${hiddenFields(proof)}<input type="hidden" name="${revokeField}" value="${escapeHtml(device.deviceId)}"><button type="submit" aria-label="Revoke ${escapeHtml(device.deviceName)}">Revoke</button></form>`;

const deviceRow = (device: DeviceSummary, action: string) =>
  `<li><p><strong>${escapeHtml(device.deviceName)}</strong>, paired on ${pairedDate(device)}</p>${action}</li>`;

const deviceListHtml = (
  devices: readonly DeviceSummary[],
  actionOf: (device: DeviceSummary) => string
) =>
  devices.length === 0
    ? "<p>No iPhone is paired with Billy.</p>"
    : `<ul>${devices.map((device) => deviceRow(device, actionOf(device))).join("")}</ul>`;

const listPage = (proof: OwnerProof, devices: readonly DeviceSummary[]) =>
  page(
    200,
    "Your devices",
    `<p>These iPhones are paired with Billy. Revoke a phone that you lost or do not use. It disconnects at once, cannot connect again, and deletes its copy of your chat when it is next online.</p>${deviceListHtml(devices, (device) => revokeForm(proof, device))}<p>One link revokes one device. To revoke another device, open the Your devices button again.</p>`
  );

const revokedPage = (revokedName: string, devices: readonly DeviceSummary[]) =>
  page(
    200,
    "Device revoked",
    `<p>${escapeHtml(revokedName)} is revoked. It cannot connect to Billy again.</p><h2>Still paired</h2>${deviceListHtml(devices, () => "")}<p>To revoke another device, open the Your devices button in your chat with Billy again.</p>`
  );

const noSuchDevicePage = (devices: readonly DeviceSummary[]) =>
  page(
    404,
    "Not paired",
    `<p>This device is not paired anymore.</p>${deviceListHtml(devices, () => "")}`
  );

const proofParamsOf = (params: URLSearchParams) => {
  const revoke = params.getAll(revokeField);
  const proofParams = new URLSearchParams(params);
  proofParams.delete(revokeField);
  return { revoke, proofParams };
};

const minutesFrom = (now: DateTime.Utc, minutes: number) =>
  DateTime.formatIso(DateTime.addDuration(now, Duration.minutes(minutes)));

const revokeForProof = Effect.fnUntraced(function* revokeForProof(
  env: Env,
  proof: OwnerProof,
  deviceId: typeof DeviceIdSchema.Type
) {
  const now = yield* DateTime.now;
  const directory = yield* Directory;
  const revoke = yield* directory.revokeDeviceForProof(
    { ownerId: proof.ownerId, deviceId },
    {
      proofHash: yield* sha256Hex(proof.proofId),
      now: DateTime.formatIso(now),
      expiresAt: minutesFrom(now, usedProofLifetimeMinutes),
    }
  );
  if (revoke !== "ProofUsed") {
    yield* closeDeviceSockets(env, proof.ownerId, [deviceId]);
  }
  return revoke;
});

interface RevokeRequest {
  readonly proof: OwnerProof;
  readonly revokeValues: readonly string[];
  readonly startedAt: number;
}

const answerRevoke = Effect.fnUntraced(function* answerRevoke(
  env: Env,
  { proof, revokeValues, startedAt }: RevokeRequest
) {
  const [revokeValue] = revokeValues;
  const deviceId = Schema.decodeUnknownOption(DeviceIdSchema)(revokeValue);
  if (revokeValues.length !== 1 || Option.isNone(deviceId)) {
    return refusedPage();
  }
  const before = yield* deviceListOf(proof.ownerId, undefined);
  const revoke = yield* revokeForProof(env, proof, deviceId.value);
  const after = yield* deviceListOf(proof.ownerId, undefined);
  switch (revoke) {
    case "Revoked": {
      const revoked = before.devices.find(
        (device) => device.deviceId === deviceId.value
      );
      return revokedPage(revoked?.deviceName ?? "The device", after.devices);
    }
    case "NoSuchDevice": {
      return noSuchDevicePage(after.devices);
    }
    case "ProofUsed": {
      yield* recordRefusal("owner_proof_refused", proof.ownerId, startedAt);
      return refusedPage();
    }
    default: {
      return revoke satisfies never;
    }
  }
});

export const handleYourDevices = Effect.fnUntraced(function* handleYourDevices(
  request: Request,
  env: Env
) {
  const startedAt = yield* Clock.currentTimeMillis;
  const limiter = env.PAIRING_RATE_LIMIT;
  const isPost = request.method === "POST";
  if (
    isPost &&
    (yield* isOverLimit(
      limiter,
      `devices-ip:${clientAddressOf(request)}`,
      startedAt
    ))
  ) {
    return tooManyAttemptsPage();
  }
  const { revoke, proofParams } = proofParamsOf(yield* loginParamsOf(request));
  const proof = yield* ownerProofOf(proofParams, yourDevicesPagePath, env);
  if (Option.isNone(proof)) {
    yield* recordRefusal("owner_proof_refused", undefined, startedAt);
    return refusedPage();
  }
  if (!isPost) {
    const list = yield* deviceListOf(proof.value.ownerId, undefined);
    return listPage(proof.value, list.devices);
  }
  if (
    yield* isOverLimit(
      limiter,
      `devices-owner:${proof.value.ownerId}`,
      startedAt
    )
  ) {
    return tooManyAttemptsPage();
  }
  return yield* answerRevoke(env, {
    proof: proof.value,
    revokeValues: revoke,
    startedAt,
  });
});
