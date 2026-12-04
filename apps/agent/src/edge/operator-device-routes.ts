import { Effect, Option, Schema } from "effect";

import { Directory } from "../directory/directory.ts";
import { OwnerIdSchema } from "../owner-id.ts";
import { revokeDeviceAndCloseSockets } from "./device-management.ts";
import {
  ListDevicesRequestSchema,
  OperatorRevokeDeviceRequestSchema,
} from "./operator-contract.ts";
import type {
  OperatorDeviceList,
  OperatorRevokedDevice,
} from "./operator-contract.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

const json = (status: number, body: unknown) => Response.json(body, { status });

const noSuchOwner = () =>
  json(404, { error: "The Directory has no such Owner." });

export const handleOperatorListDevices = Effect.fnUntraced(
  function* handleOperatorListDevices(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const query = yield* Schema.decodeUnknownEffect(ListDevicesRequestSchema)(
      Object.fromEntries(new URL(request.url).searchParams)
    ).pipe(Effect.option);
    if (Option.isNone(query)) {
      return json(400, { error: "Send the query ownerId." });
    }
    const ownerId = OwnerIdSchema.make(query.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return noSuchOwner();
    }
    const devices = yield* directory.listDevices(ownerId);
    return json(200, { devices } satisfies OperatorDeviceList);
  }
);

export const handleOperatorRevokeDevice = Effect.fnUntraced(
  function* handleOperatorRevokeDevice(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(
        Schema.decodeUnknownEffect(OperatorRevokeDeviceRequestSchema)
      ),
      Effect.option
    );
    if (Option.isNone(body)) {
      return json(400, {
        error: "Send a JSON body with an ownerId and a deviceId.",
      });
    }
    const ownerId = OwnerIdSchema.make(body.value.ownerId);
    const { deviceId } = body.value;
    const revoke = yield* revokeDeviceAndCloseSockets(env, {
      ownerId,
      deviceId,
    });
    return revoke === "Revoked"
      ? json(200, { revoked: deviceId } satisfies OperatorRevokedDevice)
      : json(404, { error: "The Owner has no such Device." });
  }
);
