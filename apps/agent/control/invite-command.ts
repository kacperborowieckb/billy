import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";

import { runInviteFlow } from "./invite-flow.ts";
import {
  addInvite,
  cancelInvite,
  listInvites,
  removeFriend,
  renderAddedInvite,
  renderInviteList,
  renderRemovedFriend,
  renderRestoredFriend,
  undoRemoval,
} from "./invite.ts";
import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "./operator.ts";
import { confirmRemoval } from "./removal-confirmation.ts";
import { runRemovalFlow } from "./removal-flow.ts";

const urlFlag = Flag.String("url").pipe(
  Flag.withDescription("The Worker URL"),
  Flag.withDefault(localWorkerUrl)
);

const inviteFlag = Flag.String("invite").pipe(
  Flag.withDescription("The invite id from invite list")
);

const inviteAdd = Command.make(
  "add",
  {
    friend: Flag.String("friend").pipe(
      Flag.withDescription(
        "Your label for the friend. Only invite list shows it."
      )
    ),
    from: Flag.String("from").pipe(
      Flag.withDescription("Your name, as the friend sees it in the welcome.")
    ),
    url: urlFlag,
  },
  ({ friend, from, url }) =>
    Effect.gen(function* inviteAddCommand() {
      const token = yield* operatorTokenFor(url);
      const invite = yield* addInvite(
        { workerUrl: url, token },
        { friendLabel: friend, inviterName: from }
      );
      yield* Console.log(renderAddedInvite(invite));
    })
).pipe(
  Command.withDescription(
    `Make a Telegram link that adds one friend as a new Owner. It works once and expires after 7 days. The link shows only here. ${operatorTokenSource}`
  )
);

const inviteList = Command.make("list", { url: urlFlag }, ({ url }) =>
  Effect.gen(function* inviteListCommand() {
    const token = yield* operatorTokenFor(url);
    const list = yield* listInvites({ workerUrl: url, token });
    yield* Console.log(renderInviteList(list));
  })
).pipe(
  Command.withDescription(
    `List the invites: the invite id, the label of the friend, the state, the Owner Id of a friend who joined, and the expiry. For a removed friend it shows the deletion date and each failed deletion. It shows no link. ${operatorTokenSource}`
  )
);

const inviteCancel = Command.make(
  "cancel",
  {
    invite: inviteFlag,
    url: urlFlag,
  },
  ({ invite: inviteId, url }) =>
    Effect.gen(function* inviteCancelCommand() {
      const token = yield* operatorTokenFor(url);
      const { cancelled } = yield* cancelInvite(
        { workerUrl: url, token },
        inviteId
      );
      yield* Console.log(`Cancelled invite ${cancelled}. Its link is dead.`);
    })
).pipe(
  Command.withDescription(
    `Cancel an invite that nobody used. ${operatorTokenSource}`
  )
);

const inviteRemove = Command.make(
  "remove",
  { invite: inviteFlag, url: urlFlag },
  ({ invite: inviteId, url }) =>
    Effect.gen(function* inviteRemoveCommand() {
      const instance = { workerUrl: url, token: yield* operatorTokenFor(url) };
      if (!(yield* confirmRemoval(instance, inviteId))) {
        yield* Console.log("Nothing changed.");
        return;
      }
      yield* Console.log(
        renderRemovedFriend(yield* removeFriend(instance, inviteId))
      );
    })
).pipe(
  Command.withDescription(
    `End the access of a friend who joined with an invite, and delete their data after 30 days. It asks for confirmation first. ${operatorTokenSource}`
  )
);

const inviteUndoRemoval = Command.make(
  "undo-removal",
  { invite: inviteFlag, url: urlFlag },
  ({ invite: inviteId, url }) =>
    Effect.gen(function* inviteUndoRemovalCommand() {
      const instance = { workerUrl: url, token: yield* operatorTokenFor(url) };
      yield* Console.log(
        renderRestoredFriend(yield* undoRemoval(instance, inviteId))
      );
    })
).pipe(
  Command.withDescription(
    `Give a removed friend the same data and access back, before the deletion starts. ${operatorTokenSource}`
  )
);

const inviteFlow = Command.make("flow", {}, () => runInviteFlow).pipe(
  Command.withDescription(
    "Prove invites on a local Worker with temporary storage, a fake Telegram API, and a fake model: invite, open, tap, the first onboarding message, and each refused link. No network."
  )
);

const inviteRemovalFlow = Command.make(
  "removal-flow",
  {},
  () => runRemovalFlow
).pipe(
  Command.withDescription(
    "Prove a removal on a local Worker with temporary storage, a fake Telegram API, and a fake model: remove, a due Reminder that stays silent, undo, remove again, a failed deletion, and the deletion after 30 days with a check of each store. It waits for a real Reminder, so it takes about two minutes. No network."
  )
);

export const invite = Command.make("invite").pipe(
  Command.withDescription("Invite a friend as a new Owner of an Instance"),
  Command.withSubcommands([
    inviteAdd,
    inviteList,
    inviteCancel,
    inviteRemove,
    inviteUndoRemoval,
    inviteFlow,
    inviteRemovalFlow,
  ])
);
