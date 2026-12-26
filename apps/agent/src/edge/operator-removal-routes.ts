import { DateTime, Effect, Option, Schema } from "effect";

import { accessEndedText } from "../channels/telegram/owner-link-texts.ts";
import { privateChatOf } from "../channels/telegram/telegram-identity.ts";
import { sendPart } from "../channels/telegram/telegram-send.ts";
import { Directory } from "../directory/directory.ts";
import type {
  JoinedFriend,
  NotAFriend,
} from "../directory/removal-directory.ts";
import { deletionDateAfterRemoval } from "../directory/removal-period.ts";
import {
  restorePersonalAgent,
  stopPersonalAgent,
} from "../owner-removal/personal-agent-access.ts";
import { InviteIdRequestSchema } from "./operator-contract.ts";
import type { RemovedFriend, RestoredFriend } from "./operator-contract.ts";
import { bearerToken, matchesSecret } from "./secret.ts";
import { telegramConfigOf } from "./telegram-config.ts";

const json = (status: number, body: unknown) => Response.json(body, { status });

const inviteIdOf = (request: Request) =>
  Effect.tryPromise(() => request.json<unknown>()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(InviteIdRequestSchema)),
    Effect.map(({ inviteId }) => inviteId),
    Effect.option
  );

const noInviteId = () =>
  json(400, { error: "Send a JSON body with an inviteId." });

const refusalOf = ({ _tag }: NotAFriend) =>
  _tag === "NoSuchInvite"
    ? json(404, { error: "The Directory has no such invite." })
    : json(409, { error: "Nobody joined with this invite." });

const deletionStarted = () =>
  json(409, { error: "The deletion of the data of this friend started." });

const sendRemovalText = Effect.fnUntraced(function* sendRemovalText(
  env: Env,
  { ownerId, inviterName }: JoinedFriend
) {
  const directory = yield* Directory;
  const now = DateTime.formatIso(yield* DateTime.now);
  if (!(yield* directory.claimRemovalText(ownerId, now))) {
    return "sent_before" satisfies RemovedFriend["removalText"];
  }
  const chats = (yield* directory.channelIdentitiesOf(ownerId)).flatMap(
    (identity) => Option.toArray(privateChatOf(identity))
  );
  const deliveries = yield* Effect.forEach(chats, (conversationId) =>
    sendPart(telegramConfigOf(env), {
      conversationId,
      text: accessEndedText(inviterName),
    })
  );
  return deliveries.some(({ _tag }) => _tag === "Confirmed")
    ? ("sent" satisfies RemovedFriend["removalText"])
    : ("not_sent" satisfies RemovedFriend["removalText"]);
});

export const handleRemoveFriend = Effect.fnUntraced(
  function* handleRemoveFriend(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const inviteId = yield* inviteIdOf(request);
    if (Option.isNone(inviteId)) {
      return noInviteId();
    }
    const directory = yield* Directory;
    const now = yield* DateTime.now;
    const removal = yield* directory.removeFriend({
      inviteId: inviteId.value,
      now: DateTime.formatIso(now),
      deleteAt: DateTime.formatIso(deletionDateAfterRemoval(now)),
    });
    if (removal._tag === "DeletionStarted") {
      return deletionStarted();
    }
    if (removal._tag !== "Removed") {
      return refusalOf(removal);
    }
    const { friend, deleteAt } = removal;
    const stopped = yield* stopPersonalAgent(env, friend.ownerId).pipe(
      Effect.tapCause((cause) =>
        Effect.logError(
          "The Personal Agent of a removed Owner did not stop",
          cause
        )
      ),
      Effect.option
    );
    if (Option.isNone(stopped)) {
      return json(502, {
        error:
          "The removal is stored, but Billy did not stop for this friend. Run the command again.",
      });
    }
    return json(200, {
      friendLabel: friend.friendLabel,
      deleteAt,
      removalText: yield* sendRemovalText(env, friend),
    } satisfies RemovedFriend);
  }
);

export const handleUndoRemoval = Effect.fnUntraced(function* handleUndoRemoval(
  request: Request,
  env: Env
) {
  if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
    return new Response(null, { status: 401 });
  }
  const inviteId = yield* inviteIdOf(request);
  if (Option.isNone(inviteId)) {
    return noInviteId();
  }
  const directory = yield* Directory;
  const undo = yield* directory.undoFriendRemoval(inviteId.value);
  if (undo._tag === "DeletionStarted") {
    return deletionStarted();
  }
  if (undo._tag !== "Undone") {
    return refusalOf(undo);
  }
  const { ownerId, friendLabel } = undo.friend;
  const restored = yield* restorePersonalAgent(env, ownerId).pipe(
    Effect.tapCause((cause) =>
      Effect.logError(
        "The Personal Agent of an Owner did not start again",
        cause
      )
    ),
    Effect.option
  );
  return Option.isNone(restored)
    ? json(502, {
        error:
          "The undo is stored, but Billy did not start again for this friend. Run the command again.",
      })
    : json(200, { friendLabel } satisfies RestoredFriend);
});
