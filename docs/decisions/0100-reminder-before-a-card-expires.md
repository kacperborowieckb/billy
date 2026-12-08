# 0100: Code sends one reminder before a card expires, and the Brief names every expired card

Status: accepted

## Decision

This record changes one rule of [0074](archive/0074-brief-names-expired-approvals.md): the Brief listed only the expired Approvals of the gate.

- At 3/4 of the lifetime of a `pending` card, code sends one reminder with the same lines and buttons. In Quiet Hours, it waits for their end.
- The reminder goes to the Primary Channel.
- The Brief lists each expired card, Proposals and Server Questions included.
- A Check-in card gets no reminder and is not in the list.

The rules are in [Approvals and trust](../areas/approvals-and-trust.md).

## Why

A card expired with no message, so the Owner could miss a change that they asked for or that Billy offered. The reminder is a message that the Owner did not just ask for, like a Schedule run, so it goes where Schedule runs go.

A Check-in is a question about a habit, not a change that waits. It has Later and Tomorrow, an Outcome of `ignored`, and a send Budget. A reminder would double each ignored Check-in and pass the Budget.

## Considered options

- **Send the reminder to the Channel of the card.** A card of the app would then give no alert on the phone of an Owner whose Primary Channel is Telegram.
- **Edit the card instead of a new message.** An edit gives no alert.
- **A reminder for Check-in cards too.** See above.

## Review when

The app has push notifications, so a reminder of an app card can alert the phone from the app.
