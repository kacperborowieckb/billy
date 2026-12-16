import { Data, DateTime, Effect } from "effect";
import { Prompt } from "effect/cli";

import { deletionDateAfterRemoval } from "../src/directory/removal-period.ts";
import type { InviteList } from "../src/edge/operator-contract.ts";
import { listInvites } from "./invite.ts";
import type { OperatorInstance } from "./invite.ts";

export class NoFriendToRemove extends Data.TaggedError("NoFriendToRemove")<{
  readonly inviteId: string;
}> {
  override get message() {
    return `No friend joined with the invite ${this.inviteId}. invite list shows the invites.`;
  }
}

type ListedInvite = InviteList["invites"][number];

const removalQuestion = (
  { friendLabel, ownerId, removal }: ListedInvite,
  now: DateTime.Utc
) => {
  const deleteAt =
    removal?.deleteAt ?? DateTime.formatIso(deletionDateAfterRemoval(now));
  return `Remove ${friendLabel} (Owner ${ownerId})? Their access ends now, and their data is deleted on ${deleteAt}.`;
};

export const confirmRemoval = Effect.fnUntraced(function* confirmRemoval(
  instance: OperatorInstance,
  inviteId: string
) {
  const { invites } = yield* listInvites(instance);
  const listed = invites.find((candidate) => candidate.inviteId === inviteId);
  if (listed === undefined || listed.ownerId === null) {
    return yield* new NoFriendToRemove({ inviteId });
  }
  const message = removalQuestion(listed, yield* DateTime.now);
  return yield* Prompt.run(Prompt.Confirm({ message }));
});
