import { InstanceUrlSchema, pairingLinkOf } from "@repo/contracts/pairing";
import type { InstanceUrl } from "@repo/contracts/pairing";
import { Data, Effect, Schema } from "effect";
import { renderUnicodeCompact } from "uqr";

import { PairingCodeResponseSchema } from "../src/edge/operator-contract.ts";
import type { PairingCodeResponse } from "../src/edge/operator-contract.ts";
import { InstanceUrlRefused } from "./instance-url-refused.ts";
import { operatorPost } from "./operator-request.ts";

export class PairingCodeNotMade extends Data.TaggedError("PairingCodeNotMade")<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not make a pairing code (${this.status}): ${this.detail}`;
  }
}

export const instanceUrlOf = (url: string) =>
  Schema.decodeUnknownEffect(InstanceUrlSchema)(url.replace(/\/+$/u, "")).pipe(
    Effect.mapError(() => new InstanceUrlRefused({ url }))
  );

export const makePairingCode = Effect.fnUntraced(function* makePairingCode({
  workerUrl,
  token,
  ownerId,
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
}) {
  const response = yield* operatorPost({
    workerUrl,
    path: "/operator/pairing-codes",
    token,
    body: { ownerId },
  });
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 201) {
    return yield* new PairingCodeNotMade({
      status: response.status,
      detail: body,
    });
  }
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(PairingCodeResponseSchema)
  )(body);
});

const qrQuietZoneModules = 4;

export const renderPairingCode = (
  instanceUrl: InstanceUrl,
  { code, expiresAt }: PairingCodeResponse
) => {
  const link = pairingLinkOf({ instanceUrl, code });
  return [
    "Scan this QR code in the Billy app (Connect to Billy), or paste the link there.",
    "",
    renderUnicodeCompact(link, { border: qrQuietZoneModules }),
    "",
    `Link: ${link}`,
    `Code: ${code}`,
    `Instance URL: ${instanceUrl}`,
    `Valid until: ${expiresAt} (one use)`,
  ].join("\n");
};
