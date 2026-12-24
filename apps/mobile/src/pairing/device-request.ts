import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { Pairing } from "@repo/contracts/device-socket";

export const deviceRequest = async (
  pairing: Pairing,
  path: string,
  init: RequestInit
) =>
  await fetch(`${pairing.instanceUrl}${path}`, {
    ...init,
    redirect: "error",
    headers: {
      ...init.headers,
      Authorization: deviceAuthorizationOf(pairing),
    },
  }).catch(() => null);

export const postJson = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
