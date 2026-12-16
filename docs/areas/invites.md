# Invites

The current rules for how the Operator adds a friend as a new Owner. The reasons are in [decision 0116](../decisions/0116-invited-friends-share-the-instance.md). Terms follow [CONTEXT.md](../../CONTEXT.md). The code is in `src/directory/invite-directory.ts`, `src/edge/operator-invite-routes.ts`, and `src/edge/telegram-invite.ts` of `apps/agent`.

Built: make, open, join, list, and cancel ([#1000](https://github.com/kacperborowieckb/billy/issues/1000)). Not built: remove a friend, undo the removal, and delete the data ([#1001](https://github.com/kacperborowieckb/billy/issues/1001)).

## Why

- A friend shares the Instance of the Operator, so only the Operator can add one ([decision 0116](../decisions/0116-invited-friends-share-the-instance.md)). Billy's chat gets no such power.
- The Operator pays for each new Owner, so each one starts with the default [Owner Cost Limit](../decisions/0090-owner-cost-limit.md).
- A stranger can find the bot, so a person with no link gets no answer, and a link costs no model request before the tap.

## The Operator

- **Only the control CLI.** `pnpm control invite add`, `invite list`, and `invite cancel` call the Operator routes with the Operator token. Billy's chat has no tool for invites.
- **Make.** `invite add --friend <label> --from <name>` prints the Telegram link. The label is for the Operator. The name is in the welcome that the friend sees. The Worker asks Telegram for the name of the bot (`getMe`). When Telegram does not answer, no invite exists.
- **The link.** `https://t.me/<bot>?start=<code>`. The code has 256 random bits. The Directory stores only its SHA-256 hash, so the link shows only once. It works once and expires after 7 days.
- **List.** `invite list` shows the invite id, the label, the state, the expiry, and the Owner Id of a friend who joined. It shows no code and no message text.
- **States.** `waiting`, `joined`, `cancelled`, or `expired`. Code derives the state from the row and the time.
- **Cancel.** `invite cancel --invite <id>` ends an invite that nobody used. A used invite answers 409 and does not change.

## The friend

- **Open.** Telegram sends `/start <code>`. For a usable invite, code answers `hey, i'm billy. {name} invited you` with the button `Let's go`. Nothing is written, and the model gets no request.
- **Tap.** In one D1 batch, the Directory adds the Owner and the Telegram Channel Identity and marks the invite as used, only when the invite is usable and the person is not an Owner. So two taps, or two people, give one Owner. The new Owner has the default [Owner Cost Limit](../decisions/0090-owner-cost-limit.md).
- **The start.** The Personal Agent of the new Owner gets `Let's go` as an Owner message, and its reply starts the [Onboarding](schedules-and-proactivity.md#onboarding). The message has one fixed id for each invite, so a second tap or a repeated Telegram update starts no second Turn. If the start fails after the join, the repeated update starts it.
- **A link that does not work.** An expired, used, cancelled, or wrong link gets `this link doesn't work, ask for a new one` and adds nothing. Each `/start` with a code counts as a link.
- **Already an Owner.** An active Owner who opens any link gets `you're already in, just text me`. The invite stays unused. A suspended Owner gets no answer.
- **No link.** A person who is not an Owner and writes without a link gets no answer.
- **Rate limit.** A person who is not an Owner gets at most 10 invite answers in a minute. Above that, code sends nothing. An Owner has no such limit, so a repeated Telegram update after the join always starts a lost onboarding.
- **A text that Telegram does not take.** Code writes a warning to the log and does not send the text again. The friend can open the link again.
- **The code stays out of the chat history.** The Edge answers `/start <code>` itself, so the code never reaches a Personal Agent, the Journal, or the model.

## Deploy

The Directory migration `20261216100521_invites` adds the table `invites`. Apply the Directory migrations with `wrangler d1 migrations apply` before a deploy of this change.
