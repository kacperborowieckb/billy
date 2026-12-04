import {
  ownerProofTokenLifetimeSeconds,
  OwnerProofTokenSchema,
} from "@repo/contracts/owner-proof";
import type { OwnerProofToken } from "@repo/contracts/owner-proof";
import { DeviceIdSchema } from "@repo/contracts/pairing";
import type { DeviceId } from "@repo/contracts/pairing";
import { Clock, Data, DateTime, Effect, Option, Schema } from "effect";

import { base64UrlOf, bytesOfBase64 } from "../base64-url.ts";

const tokenPurpose = "billy-owner-proof-token-v1";

const keyBytes = 32;

const nonceBytes = 16;

const encoder = new TextEncoder();

export class OwnerProofKeyInvalid extends Data.TaggedError(
  "OwnerProofKeyInvalid"
)<{ readonly reason: string }> {}

const keyOf = (secret: string | undefined) =>
  Effect.gen(function* keyOfEffect() {
    const bytes = yield* Effect.try({
      try: () => bytesOfBase64(secret ?? ""),
      catch: () =>
        new OwnerProofKeyInvalid({ reason: "The key is not base64" }),
    });
    if (bytes.byteLength !== keyBytes) {
      return yield* new OwnerProofKeyInvalid({
        reason: `The key must have ${keyBytes} bytes`,
      });
    }
    return yield* Effect.promise(() =>
      crypto.subtle.importKey(
        "raw",
        bytes,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign", "verify"]
      )
    );
  });

interface TokenClaims {
  readonly deviceId: DeviceId;
  readonly expiresAtSeconds: number;
  readonly nonce: string;
}

const signedBytesOf = (claims: TokenClaims, pagePath: string) =>
  encoder.encode(
    [
      tokenPurpose,
      claims.deviceId,
      String(claims.expiresAtSeconds),
      claims.nonce,
      pagePath,
    ].join("\n")
  );

const nowSeconds = Clock.currentTimeMillis.pipe(
  Effect.map((millis) => Math.floor(millis / 1000))
);

export const issueOwnerProofToken = Effect.fnUntraced(
  function* issueOwnerProofToken(
    secret: string | undefined,
    deviceId: DeviceId,
    pagePath: string
  ) {
    const key = yield* keyOf(secret);
    const claims: TokenClaims = {
      deviceId,
      expiresAtSeconds: (yield* nowSeconds) + ownerProofTokenLifetimeSeconds,
      nonce: base64UrlOf(crypto.getRandomValues(new Uint8Array(nonceBytes))),
    };
    const mac = yield* Effect.promise(() =>
      crypto.subtle.sign("HMAC", key, signedBytesOf(claims, pagePath))
    );
    return {
      token: OwnerProofTokenSchema.make(
        `${claims.deviceId}.${claims.expiresAtSeconds}.${claims.nonce}.${base64UrlOf(new Uint8Array(mac))}`
      ),
      expiresAt: DateTime.formatIso(
        DateTime.makeUnsafe(claims.expiresAtSeconds * 1000)
      ),
    };
  }
);

export type CheckedOwnerProofToken =
  | {
      readonly _tag: "Valid";
      readonly deviceId: DeviceId;
      readonly nonce: string;
    }
  | {
      readonly _tag: "Refused";
      readonly reason: "malformed" | "bad_signature" | "expired";
    };

const tokenParts =
  /^(?<deviceId>[\w-]+)\.(?<expires>\d{1,12})\.(?<nonce>[\w-]+)\.(?<mac>[\w-]+)$/u;

const claimsOf = (token: string) => {
  const groups = Schema.is(OwnerProofTokenSchema)(token)
    ? tokenParts.exec(token)?.groups
    : undefined;
  const deviceId = Schema.decodeUnknownOption(DeviceIdSchema)(groups?.deviceId);
  if (
    Option.isNone(deviceId) ||
    groups?.expires === undefined ||
    groups.nonce === undefined ||
    groups.mac === undefined
  ) {
    return Option.none();
  }
  return Option.some({
    claims: {
      deviceId: deviceId.value,
      expiresAtSeconds: Number(groups.expires),
      nonce: groups.nonce,
    },
    mac: groups.mac,
  });
};

const macBytesOf = (mac: string) =>
  Effect.try(() => bytesOfBase64(mac)).pipe(Effect.option);

export const checkOwnerProofToken = Effect.fnUntraced(
  function* checkOwnerProofToken(
    secret: string | undefined,
    token: OwnerProofToken | string,
    pagePath: string
  ) {
    const parsed = claimsOf(token);
    if (Option.isNone(parsed)) {
      return {
        _tag: "Refused",
        reason: "malformed",
      } satisfies CheckedOwnerProofToken;
    }
    const { claims, mac } = parsed.value;
    const macBytes = yield* macBytesOf(mac);
    const key = yield* keyOf(secret);
    const signed =
      Option.isSome(macBytes) &&
      (yield* Effect.promise(() =>
        crypto.subtle.verify(
          "HMAC",
          key,
          macBytes.value,
          signedBytesOf(claims, pagePath)
        )
      ));
    if (!signed) {
      return {
        _tag: "Refused",
        reason: "bad_signature",
      } satisfies CheckedOwnerProofToken;
    }
    const now = yield* nowSeconds;
    if (
      claims.expiresAtSeconds <= now ||
      claims.expiresAtSeconds > now + ownerProofTokenLifetimeSeconds
    ) {
      return {
        _tag: "Refused",
        reason: "expired",
      } satisfies CheckedOwnerProofToken;
    }
    return {
      _tag: "Valid",
      deviceId: claims.deviceId,
      nonce: claims.nonce,
    } satisfies CheckedOwnerProofToken;
  }
);
