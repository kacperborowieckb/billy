import { yourDevicesPagePath } from "@repo/contracts/devices";
import { OwnerProofTokenRequestSchema } from "@repo/contracts/owner-proof";
import type {
  IssuedOwnerProofToken,
  OwnerProofTokenRefusal,
} from "@repo/contracts/owner-proof";
import { Clock, Effect, Option, Schema } from "effect";

import { pairingEdgePath } from "../pairing/pairing-edge-path.ts";
import { authorizeDevice } from "./device-authorization.ts";
import { mcpConnectPath } from "./mcp-connect.ts";
import { issueOwnerProofToken } from "./owner-proof-token.ts";

const ownerProofPagePaths: ReadonlySet<string> = new Set([
  mcpConnectPath,
  pairingEdgePath,
  yourDevicesPagePath,
]);

const tokenLimitKeyPrefix = "owner-proof-";

const refuse = (status: number, refusal: OwnerProofTokenRefusal["refusal"]) =>
  Response.json({ refusal } satisfies OwnerProofTokenRefusal, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

const pagePathOf = (edgePath: string) =>
  new URL(edgePath, "https://edge.invalid").pathname;

export const handleOwnerProofToken = Effect.fnUntraced(
  function* handleOwnerProofToken(request: Request, env: Env) {
    const startedAt = yield* Clock.currentTimeMillis;
    const device = yield* authorizeDevice(
      request,
      { limiter: env.DEVICE_SOCKET_RATE_LIMIT, keyPrefix: tokenLimitKeyPrefix },
      startedAt
    );
    if (device._tag === "Refused") {
      return device.status === 429
        ? refuse(429, "too_many_attempts")
        : new Response(null, { status: device.status });
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(OwnerProofTokenRequestSchema)),
      Effect.option
    );
    if (Option.isNone(body)) {
      return refuse(400, "invalid_request");
    }
    const pagePath = pagePathOf(body.value.edgePath);
    if (!ownerProofPagePaths.has(pagePath)) {
      return refuse(400, "not_an_owner_proof_page");
    }
    const issued = yield* issueOwnerProofToken(
      env.OWNER_PROOF_TOKEN_KEY,
      device.deviceId,
      pagePath
    ).pipe(
      Effect.map(Option.some),
      Effect.catchTag("OwnerProofKeyInvalid", (error) =>
        Effect.as(
          Effect.logError(
            "The Owner proof token key is not valid",
            error.reason
          ),
          Option.none()
        )
      )
    );
    if (Option.isNone(issued)) {
      return refuse(503, "unavailable");
    }
    return Response.json(issued.value satisfies IssuedOwnerProofToken, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  }
);
