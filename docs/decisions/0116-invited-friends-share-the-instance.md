# 0116: An invited friend is a new Owner on the Operator's Instance and Telegram bot

Status: accepted

Date: 2026-12-16

The rules come from [#560](https://github.com/kacperborowieckb/billy/issues/560), which the repository owner approved. The ticket is [#1000](https://github.com/kacperborowieckb/billy/issues/1000).

It changes two sentences of [0004](0004-owners-and-channels.md): "A self-host Instance has one Owner", and the part of the MVP list that excludes "a Telegram bot shared by many Owners". All other rules of 0004 stay in force. Each Owner has one Personal Agent and separate data, and Registration stays closed.

## Decision

- **One Instance, one bot.** Friends that the Operator invites become Owners on the same Instance. They use the same Telegram bot. The Directory finds the Owner of each message from the Telegram user id, as before.
- **Only the Operator invites**, with the control CLI and the Operator token. The model has no tool for invites, and Billy's chat has no invite feature.
- **The link is a Telegram start link** with a random 256-bit code. The Directory stores only its SHA-256 hash. One link adds one Owner and expires after 7 days.
- **The tap adds the Owner, not the link.** Opening the link sends a fixed text with one button. Only the press uses the invite, in one D1 batch that also adds the Owner and the Channel Identity.
- **The press is the first message of the new Owner.** The Personal Agent gets "Let's go" as an Owner message, so the existing onboarding starts with no second path.
- **The invite row stays after the join.** It says which friend is which Owner, and it keeps the name that the friend saw as the inviter. Only the deletion of a removed friend deletes it ([0117](0117-removal-and-forget-me-for-the-account.md)).

The current rules are in [Invites](../areas/invites.md).

## Why

[The vision](../product/vision.md) and [the MVP](../product/mvp.md) put 2 or 3 friends on the Operator's Instance. 0004 already makes each Owner separate in storage, so a shared bot changes only how a friend becomes an Owner. A friend needs no Cloudflare account, no bot, and no setup.

An invite is a credential: the person with the link gets an Owner that the Operator pays for. So the model cannot make one, the store cannot leak one, and it dies after one use or 7 days. The [Owner Cost Limit](0090-owner-cost-limit.md) bounds the cost of each friend.

The button makes the join a clear choice of the friend. A link that a person only opens stays usable, so a wrong recipient who does not tap does not use it up.

## Rejected options

- **One bot or one Instance for each friend.** Each friend needs a setup and a deploy, and 0004 already gives separate data.
- **`owner add` with the Telegram user id of the friend.** The Operator must find the id, and the friend gets no first message.
- **Open Registration with an approval by the Operator.** Strangers could write to the bot and get an answer.
- **An invite tool in the chat.** A prompt injection could add an Owner.
- **The plain code in the Directory**, so that the list can show the link again. A read of the Directory would then give usable links. The Operator can cancel the invite and make a new one.
- **The name of the Operator as a Worker setting.** It adds a required deploy setting for one text. The CLI asks for the name with each invite.

## Revisit if

- Friends can invite friends, or the hosted product opens Registration through `apps/platform`.
- An invite must work for the iOS app with no Telegram.
