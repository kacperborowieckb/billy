import { Data, Effect, Schema } from "effect";

import {
  AddInviteResponseSchema,
  CancelledInviteSchema,
  InviteListSchema,
  RemovedFriendSchema,
  RestoredFriendSchema,
} from "../src/edge/operator-contract.ts";
import type {
  AddInviteResponse,
  InviteList,
  RemovedFriend,
  RestoredFriend,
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

export const removeFriend = Effect.fnUntraced(function* removeFriend(
  instance: OperatorInstance,
  inviteId: string
) {
  const response = yield* operatorPost({
    ...instance,
    path: "/operator/invites/remove",
    body: { inviteId },
  });
  return Schema.decodeUnknownSync(Schema.fromJsonString(RemovedFriendSchema))(
    yield* bodyOrRefusal(response)
  );
});

export const undoRemoval = Effect.fnUntraced(function* undoRemoval(
  instance: OperatorInstance,
  inviteId: string
) {
  const response = yield* operatorPost({
    ...instance,
    path: "/operator/invites/undo-removal",
    body: { inviteId },
  });
  return Schema.decodeUnknownSync(Schema.fromJsonString(RestoredFriendSchema))(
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

export type ListedInvite = InviteList["invites"][number];

const renderRemoval = ({
  deleteAt,
  deletionStartedAt,
  failedAttempts,
  lastFailedStep,
  lastFailedAt,
}: NonNullable<ListedInvite["removal"]>) =>
  [
    `  deletion due on ${deleteAt}`,
    deletionStartedAt === null
      ? ""
      : `  started on ${deletionStartedAt}, not finished`,
    failedAttempts === 0
      ? ""
      : `  deletion failed (attempts: ${failedAttempts}, last step: ${lastFailedStep}, last time: ${lastFailedAt}), the next run tries again`,
  ].join("");

const renderInvite = ({
  inviteId,
  friendLabel,
  state,
  expiresAt,
  ownerId,
  removal,
}: ListedInvite) =>
  [
    `${inviteId}  ${friendLabel}  ${state}`,
    ownerId === null ? "" : ` as Owner ${ownerId}`,
    removal === null ? `  expires ${expiresAt}` : renderRemoval(removal),
  ].join("");

export const renderInviteList = ({ invites }: InviteList) =>
  invites.length === 0 ? "No invites." : invites.map(renderInvite).join("\n");

const removalTextLines = {
  sent: "Telegram text: sent.",
  not_sent: "Telegram text: not sent. Tell the friend yourself.",
  sent_before: "Telegram text: not sent again. Each removal tries it once.",
} as const satisfies Record<RemovedFriend["removalText"], string>;

export const renderRemovedFriend = ({
  friendLabel,
  deleteAt,
  removalText,
}: RemovedFriend) =>
  [
    `Removed ${friendLabel}. Their data is deleted on ${deleteAt}.`,
    removalTextLines[removalText],
    "Undo before that date: invite undo-removal",
  ].join("\n");

export const renderRestoredFriend = ({ friendLabel }: RestoredFriend) =>
  `${friendLabel} has the same data and access again.`;
