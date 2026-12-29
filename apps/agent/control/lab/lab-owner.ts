import { Data, Effect, Schema } from "effect";

import {
  InviteListSchema,
  OwnerListSchema,
} from "../../src/edge/operator-contract.ts";
import { operatorGet } from "../operator-request.ts";
import type { OperatorInstance } from "../operator-request.ts";

export class LabOwnerNotFound extends Data.TaggedError("LabOwnerNotFound")<{
  readonly message: string;
}> {}

const readList = Effect.fnUntraced(function* readList<List>(
  { workerUrl, token }: OperatorInstance,
  path: string,
  schema: Schema.ConstraintDecoder<List>
) {
  const response = yield* operatorGet({ workerUrl, token, path, query: {} });
  if (response.status !== 200) {
    return yield* new LabOwnerNotFound({
      message: `The Worker did not list its Owners (${response.status}).`,
    });
  }
  const list = yield* Effect.promise(() => response.json());
  return Schema.decodeUnknownSync(schema)(list);
});

export const ownerWithOpenRuns = Effect.fnUntraced(function* ownerWithOpenRuns(
  instance: OperatorInstance
) {
  const { owners } = yield* readList(
    instance,
    "/operator/owners",
    OwnerListSchema
  );
  const { invites } = yield* readList(
    instance,
    "/operator/invites",
    InviteListSchema
  );
  const invited = new Set(invites.map(({ ownerId }) => ownerId));
  const open = owners.filter(({ ownerId }) => !invited.has(ownerId));
  const [only, ...others] = open;
  if (only === undefined) {
    return yield* new LabOwnerNotFound({
      message:
        "The Instance has no Owner whose runs Billy Lab can open. For a deployed Instance, open its claim link first (pnpm control claim link --url <Worker URL> makes a new one). For a local one, run pnpm control owner add. Then start the Lab again.",
    });
  }
  if (others.length > 0) {
    return yield* new LabOwnerNotFound({
      message: `The Instance has ${open.length} Owners with no Invite. Give one with --owner: ${open.map(({ ownerId }) => ownerId).join(", ")}`,
    });
  }
  return only.ownerId;
});
