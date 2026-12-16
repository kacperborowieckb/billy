import { Data, Effect, Schema } from "effect";

import {
  AddInviteResponseSchema,
  CancelledInviteSchema,
  InviteListSchema,
} from "../src/edge/operator-contract.ts";
import type {
  AddInviteResponse,
  InviteList,
} from "../src/edge/operator-contract.ts";
import { operatorGet, operatorPost } from "./operator-request.ts";

export class InviteRequestRefused extends Data.TaggedError(
  "InviteRequestRefused"
)<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker refused the invite request (${this.status}): ${this.detail}`;
  }
}

export interface OperatorInstance {
  readonly workerUrl: string;
  readonly token: string;
}

const bodyOrRefusal = Effect.fnUntraced(function* bodyOrRefusal(
  response: Response
) {
  const body = yield* Effect.promise(() => response.text());
  if (!response.ok) {
    return yield* new InviteRequestRefused({
      status: response.status,
      detail: body,
    });
  }
  return body;
});

export const addInvite = Effect.fnUntraced(function* addInvite(
  instance: OperatorInstance,
  invite: { readonly friendLabel: string; readonly inviterName: string }
) {
  const response = yield* operatorPost({
    ...instance,
    path: "/operator/invites",
    body: invite,
  });
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(AddInviteResponseSchema)
  )(yield* bodyOrRefusal(response));
});

export const listInvites = Effect.fnUntraced(function* listInvites(
  instance: OperatorInstance
) {
  const response = yield* operatorGet({
    ...instance,
    path: "/operator/invites",
    query: {},
  });
  return Schema.decodeUnknownSync(Schema.fromJsonString(InviteListSchema))(
    yield* bodyOrRefusal(response)
  );
});

export const cancelInvite = Effect.fnUntraced(function* cancelInvite(
  instance: OperatorInstance,
  inviteId: string
) {
  const response = yield* operatorPost({
    ...instance,
    path: "/operator/invites/cancel",
    body: { inviteId },
  });
  return Schema.decodeUnknownSync(Schema.fromJsonString(CancelledInviteSchema))(
    yield* bodyOrRefusal(response)
  );
});

export const renderAddedInvite = ({
  inviteId,
  friendLabel,
  link,
  expiresAt,
}: AddInviteResponse) =>
  [
    `Invite ${inviteId} for ${friendLabel}`,
    `Link: ${link}`,
    `Works once, until ${expiresAt}`,
  ].join("\n");

export const renderInviteList = ({ invites }: InviteList) =>
  invites.length === 0
    ? "No invites."
    : invites
        .map(
          ({ inviteId, friendLabel, state, expiresAt, ownerId }) =>
            `${inviteId}  ${friendLabel}  ${state}${ownerId === null ? "" : ` as Owner ${ownerId}`}  expires ${expiresAt}`
        )
        .join("\n");
