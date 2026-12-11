import { Data, Effect, Option, Schema } from "effect";

import { AddOwnerResponseSchema } from "../src/edge/operator-contract.ts";
import type { AddOwnerResponse } from "../src/edge/operator-contract.ts";
import { throwawaySecret } from "./dev-secrets.ts";
import { localValue } from "./local-values.ts";
import { McpConnectionNotAdded } from "./mcp-connection-not-added.ts";
import { isOnThisMachine, operatorPost } from "./operator-request.ts";
import type { OperatorUrlRefused } from "./operator-request.ts";
import { OperatorTokenMissing } from "./operator-token-missing.ts";
import { wranglerConfigPath } from "./workspace.ts";

export const localWorkerUrl = "http://localhost:8787";

export class OwnerNotAdded extends Data.TaggedError("OwnerNotAdded")<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not add the Owner (${this.status}): ${this.detail}`;
  }
}

export type OwnerAddFailure = OwnerNotAdded | OperatorUrlRefused;

export const operatorTokenSource =
  "Reads OPERATOR_TOKEN from the environment or .dev.vars, or else, for a Worker on this machine, the throwaway value that dev made.";

export const operatorTokenFor = (workerUrl: string) =>
  Effect.suspend(() => {
    const token = localValue("OPERATOR_TOKEN").pipe(
      Option.orElse(() =>
        isOnThisMachine(workerUrl)
          ? throwawaySecret(wranglerConfigPath, "OPERATOR_TOKEN")
          : Option.none()
      )
    );
    return Option.isSome(token)
      ? Effect.succeed(token.value)
      : Effect.fail(
          new OperatorTokenMissing({
            message:
              "Set OPERATOR_TOKEN in the environment or in .dev.vars. For a local Worker, pnpm control dev makes one when there is no .dev.vars.",
          })
        );
  });

export const addOwner = Effect.fnUntraced(function* addOwner({
  workerUrl,
  token,
  telegramUserId,
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly telegramUserId: number | undefined;
}) {
  const response = yield* operatorPost({
    workerUrl,
    path: "/operator/owners",
    token,
    body: telegramUserId === undefined ? {} : { telegramUserId },
  });
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 201) {
    return yield* new OwnerNotAdded({ status: response.status, detail: body });
  }
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(AddOwnerResponseSchema)
  )(body);
});

const addedOwnerLines = (owner: AddOwnerResponse) =>
  owner.channelIdentity === null
    ? [
        `Added Owner ${owner.ownerId} with no Channel Identity through the Directory.`,
        `The Owner uses only the app. Pair a Device: pnpm control device pair --owner ${owner.ownerId}`,
      ]
    : [
        `Added Owner ${owner.ownerId} for ${owner.channelIdentity} through the Directory.`,
      ];

export const renderAddedOwner = (owner: AddOwnerResponse) =>
  [...addedOwnerLines(owner), `Registration: ${owner.registration}`].join("\n");

export const addMcpConnection = Effect.fnUntraced(function* addMcpConnection({
  workerUrl,
  token,
  ownerId,
  catalogId,
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly catalogId: string;
}) {
  const response = yield* operatorPost({
    workerUrl,
    path: "/operator/mcp-connections",
    token,
    body: { ownerId, catalogId },
  });
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 201) {
    return yield* new McpConnectionNotAdded({
      status: response.status,
      detail: body,
    });
  }
  return `Added the MCP Connection ${catalogId} for Owner ${ownerId} through the MCP Hub.`;
});
