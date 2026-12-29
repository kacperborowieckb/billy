# Invites

The current rules for how an Instance gets its first Owner, and how the Operator adds a friend as a new Owner and removes them. The reasons are in [decision 0116](../decisions/0116-invited-friends-share-the-instance.md) and [decision 0117](../decisions/0117-removal-and-forget-me-for-the-account.md). Terms follow [CONTEXT.md](../../CONTEXT.md). The code of the claim is in `src/directory/claim-directory.ts` and `src/edge/operator-claim-routes.ts` of `apps/agent`. The code of the invites is in `src/directory/invite-directory.ts` and `src/edge/operator-invite-routes.ts`. Both share `src/directory/owner-join.ts` and `src/edge/telegram-owner-link.ts`. The code of the removal is in `src/directory/removal-directory.ts`, `src/edge/operator-removal-routes.ts`, and `src/owner-removal/`.

Built: make, open, join, list, and cancel ([#1000](https://github.com/kacperborowieckb/billy/issues/1000)), and remove a friend, undo the removal, and delete the data ([#1001](https://github.com/kacperborowieckb/billy/issues/1001)). The claim of the first Owner ([#1238](https://github.com/kacperborowieckb/billy/issues/1238)). `./billy setup` ([#1239](https://github.com/kacperborowieckb/billy/issues/1239)) does not use it yet.

## Why

- A friend shares the Instance of the Operator, so only the Operator can add one ([decision 0116](../decisions/0116-invited-friends-share-the-instance.md)). Billy's chat gets no such power.
- The Operator pays for each new Owner, so each one starts with the default [Owner Cost Limit](../decisions/0090-owner-cost-limit.md).
- The first Owner is not a friend, so the claim is not a flag on an invite. The removal finds an Owner only through an invite, and thus no removal can reach the first Owner.
- A stranger can find the bot, so a person with no link gets no answer, and a link costs no model request before the tap.

## The first Owner

- **The claim link.** On an Instance with no Owner, `pnpm control claim link` prints a one-time Telegram link and a QR code. The first person who opens it and taps `Let's go` becomes the first Owner. So a new Operator does not look for their Telegram user id.
- **The same safety as an invite.** The link is `https://t.me/<bot>?start=claim_<code>`. The code has 256 random bits, the Directory stores only its SHA-256 hash, and the link works once and expires after 7 days. The code never reaches a Personal Agent, the Journal, or the model.
- **Not an invite.** The claim has its own table with one row, so `invite list` does not show it, and `invite remove` cannot remove the first Owner. The welcome is `hey, i'm billy. a goal, a chore, a thing you've been putting off for weeks, just say it and i'll take it from there`, an empty line, and `i'll text you first when it matters, and ask before anything i can't undo`. It names no inviter.
- **A new link replaces an unused one.** The old link stops at once, so a lost link is no problem.
- **Only with no Owner.** The Operator route answers 409 when the Instance has an Owner. An unused link adds nobody after an Owner came another way (`owner add` or an invite). The check and the join are one D1 batch, so two people who tap at the same time give one Owner.
- **The rest is the same as for a friend**: the answers to a link that does not work, to an Owner, and to a person with no link, the rate limit, and [the start](#the-friend) of the onboarding, which a repeated update does not start again.
- **The state.** `GET /operator/claim` and `claim status` give one state. `no_link`: no Owner and no link. `waiting` and `expired`: the state of the link. `claimed`: the Owner Id and the state of the first message. `owned_without_claim`: an Owner came another way.
- **The first message** is `waiting`, `sent`, or `failed`. `waiting` is also the answer when the Personal Agent cannot be read, so the claim itself is never hidden. `sent` means that Billy sent this Owner a text that is not a failure notice. A reaction does not count. `failed` gives the failed Turn as `failures` shows it. After the Operator fixes the cause, the Owner writes to Billy, and the answer changes the state to `sent`.
- **For setup code.** `control/claim.ts` has `makeClaimLink`, `readClaim`, `waitForClaim`, and `waitForFirstMessage`. A wait goes on while the Worker does not answer, and each failure is a `ClaimFailed` with a closed `reason`. `claim wait` runs both waits.

## The start time zone

- **The first Owner.** `claim link` and `./billy setup` send the time zone of their computer, and the Directory keeps it with the claim. A missing or unknown zone is not kept, and the link still works.
- **A friend.** The Edge reads the stored time zone of the inviter at the tap. The inviter is the oldest Owner who did not join with an invite.
- **Before the first Turn.** Code stores the zone as a `guess` before it sends `Let's go` to the Personal Agent, so Billy asks for no city ([the source of the time zone](schedules-and-proactivity.md#time-and-time-zone)). With no zone, or when the read fails, the start goes on and Billy asks one time.

## The Operator

- **Only the control CLI.** `pnpm control invite add`, `invite list`, `invite cancel`, `invite remove`, and `invite undo-removal` call the Operator routes with the Operator token. Billy's chat has no tool for invites or removals.
- **Make.** `invite add --friend <label> --from <name>` prints the Telegram link. The label is for the Operator. The name is in the welcome that the friend sees. The Worker asks Telegram for the name of the bot (`getMe`). When Telegram does not answer, no invite exists.
- **The link.** `https://t.me/<bot>?start=<code>`. The code has 256 random bits. The Directory stores only its SHA-256 hash, so the link shows only once. It works once and expires after 7 days.
- **List.** `invite list` shows the invite id, the label, the state, the Owner Id of a friend who joined, and the expiry. For a removed friend it shows the date of the deletion in place of the expiry. It shows no code and no message text.
- **States.** `waiting`, `joined`, `removed`, `cancelled`, or `expired`. Code derives the state from the row and the time.
- **Cancel.** `invite cancel --invite <id>` ends an invite that nobody used. A used invite answers 409 and does not change.

## The friend

- **Open.** Telegram sends `/start <code>`. For a usable invite, code answers `hey, i'm billy. {name} invited you. a goal, a chore, a thing you've been putting off for weeks, just say it and i'll take it from there`, an empty line, and `i'll text you first when it matters, and ask before anything i can't undo`, with the button `Let's go`. Nothing is written, and the model gets no request.
- **Tap.** In one D1 batch, the Directory adds the Owner and the Telegram Channel Identity and marks the invite as used, only when the invite is usable and the person is not an Owner. So two taps, or two people, give one Owner. The new Owner has the default [Owner Cost Limit](../decisions/0090-owner-cost-limit.md).
- **The start.** The Personal Agent of the new Owner gets `Let's go` as an Owner message, and code answers with the open question of the [Onboarding](schedules-and-proactivity.md#onboarding), with no model call. The message has one fixed id for each invite, so a second tap or a repeated Telegram update gives no second question. If the start fails after the join, the repeated update starts it.
- **A link that does not work.** An expired, used, cancelled, or wrong link gets `this link doesn't work, ask for a new one` and adds nothing. Each `/start` with a code counts as a link.
- **Already an Owner.** An active Owner who opens any link gets `you're already in, just text me`. The invite stays unused. A suspended Owner gets no answer.
- **No link.** A person who is not an Owner and writes without a link gets no answer.
- **Rate limit.** A person who is not an Owner gets at most 10 invite answers in a minute. Above that, code sends nothing. An Owner has no such limit, so a repeated Telegram update after the join always starts a lost onboarding.
- **A text that Telegram does not take.** Code writes a warning to the log and does not send the text again. The friend can open the link again.
- **The code stays out of the chat history.** The Edge answers `/start <code>` itself, so the code never reaches a Personal Agent, the Journal, or the model.

## Remove a friend

- **Remove.** `invite remove --invite <id>` shows the label of the friend, the Owner Id, and the deletion date, and asks for confirmation. Enter means no. Only an invite with a friend who joined can be removed, so the Operator cannot remove their own Owner.
- **At once.** Code sets the Owner to `suspended` in the Directory, stores the time of the end in the Personal Agent, closes the open Device sockets, aborts the work that runs, and stops the Background Jobs. Then the friend gets `{name} ended your access, your data is deleted in 30 days` in Telegram. `{name}` is the name from the invite.
- **The text goes out once.** The same command again finishes a removal that failed before the end, keeps the first deletion date, and sends no second text. When Telegram does not take the text, the command says so, and code does not send it again.
- **Silence.** After the removal, Billy sends nothing: no reply, Reminder, Scheduled Task, Brief, Proactive Message, or result of a Background Job. A message from the friend is dropped, and the model gets no request. A paired Device gets a 403 and keeps its pairing.
- **Undo.** `invite undo-removal --invite <id>` gives the same data, sign-ins, and paired Devices back. It sends no text. A Reminder that became due during the removal arrives after the undo. A stopped Background Job does not start again, and a message that the friend sent during the removal is lost. An undo is possible until the deletion starts. After that, both commands answer 409.
- **Delete.** Each hour, a cron trigger deletes the data of each Owner whose 30 days are over, in this order: the Devices, the MCP Hub with the stored sign-ins, the Personal Agent with the Workflow instances of its Background Jobs and the [Owner Computer](browser.md#the-owner-computer), the R2 prefix `owners/<Owner Id>/`, and the Directory rows with the invite.
- **A failed deletion.** Code deletes the storage of the Personal Agent, waits until the storage confirms it, and only then stops the object. For a failure, code writes an error to the log, and the next run tries again from the first step. `invite list` shows the due date of each deletion, a deletion that started and did not finish, the number of failed attempts, the last failed step, and its time.
- **What stays.** The Telegram chat, the data at connected services, and the logs of the providers stay. The sign-ins are deleted, but not revoked at the service ([decision 0117](../decisions/0117-removal-and-forget-me-for-the-account.md#limits)).

## Deploy

The Directory migration `20261226122217_first_owner_claim` adds the table `first_owner_claim`, and `20261228173328_claim_setup_time_zone` adds its column `setup_time_zone`. The Directory migration `20261216100521_invites` adds the table `invites`. Apply the Directory migrations with `wrangler d1 migrations apply` before a deploy of these changes. The migration `20261216105428_owner_removals` adds the table `owner_removals`, and it must also be applied first: `invite list` and the cron trigger read it. The deploy adds the cron trigger of `wrangler.jsonc`.
