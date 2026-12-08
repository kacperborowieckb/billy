# 0097: The Owner can answer an Approval card in any paired Channel

Status: accepted

## Decision

This record changes one sentence of [0092](0092-mobile-channel.md): "An Approval press is valid only in the Channel that showed the Approval message." All other rules of 0092 stay in force.

- A press, a Details press, or an early answer from any Channel of the Owner is valid. The press id deduplication and the `pending` check give at most one run.
- Each card that Telegram confirms has a copy in the Display transcript, so the app shows it with its buttons.
- A Pending Approval stores one message reference for each Channel that shows it. Code edits every referenced message.
- The status names the Channel of the answer when it is not the Channel that showed the card.
- The reply after the run goes to the Channel of the press.

Code does not send a card of the app to Telegram. So the Owner has no Telegram button for such a card, although the Personal Agent accepts a Telegram press on it. A later change that sends a card to a second Channel must store its message id in the references of the Pending Approval.

## Why

The Owner sees one assistant in two places. A press that the other Channel refused ran nothing and said "This was already answered", which was false. The Channel Identity of each press is checked before the press reaches the Personal Agent, so the Channel of the card adds no security.

A copy of an app card in Telegram would alert the phone for a message that the Owner asked for in the app, against the rule that a Turn answers in the Channel of its Event.

## Considered options

- **Keep the rule and correct the notice.** The Owner must still find the first Channel.
- **Send every card to both Channels.** Telegram would get messages for each app Turn.
