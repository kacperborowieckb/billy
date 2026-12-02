# 0053: Quote only when needed, and react to acknowledgements

Status: superseded by the [Conversation and Turns area doc](../../areas/conversation-and-turns.md)

Date: 2026-11-30

The Owner asked for this change in chat. This record changes [0022](0022-chat-replies.md) (the reply quote), [0021](0021-outcome-tools.md) (when `stay_silent` applies), and [0023](0023-reaction-outcome.md) (when `react` applies and how the model picks the emoji).

## Facts that the decision uses

- Most chats alternate: one Owner message, one agent answer. In that case the quote on each reply only repeats the message directly above it, and the Owner reads it as noise.
- The answer can come after another message. A Burst can pass `burstMaxRestarts`, and recovery can send after a reset. A Reminder or a Scheduled Task message can also go out between the Owner message and the reply. Then the quote shows which message the reply answers.
- An Owner message can arrive while the HTTP send of a reply runs. Code cannot see it before the send, so that reply can show below it with no quote. Restart covers a message that arrives before the send.
- Telegram can deliver webhooks in parallel, so an older Owner message can arrive after a newer one. Each Owner message has the send time that Telegram gives, in whole seconds.
- Known gap: a Reminder or other agent message can go out while the webhook of an earlier Owner message is still on its way. The reply to that Owner message can then have no quote. Code does not compare the Telegram send time with the Worker clock, because the two clocks differ. A fix needs the Channel order of messages.
- A reaction adds no new message to the chat. It is quieter than a text and says "seen" more clearly than silence.
- Telegram allows bots only a fixed list of standard reactions, not custom emoji. A model that does not see the list picks emoji outside it, and code then replaces them, often with 👍.

## Decision

- **Newest message.** The Owner Channel Conversation keeps the Channel message id of the newest message in the conversation (`newest_message_id`). A new Owner message sets it when the Inbox stores it; a duplicate webhook does not. Each message that the agent sends through the Channel sets it when the send is confirmed. This includes a text, the Approval messages, a document, and a proof link. A send that is not confirmed clears it, because code cannot know what the chat shows. When the record of a send fails, code logs it and tries to clear the newest message. The send keeps its result. The Telegram message exists, so a failed local write must not make the send look failed.
- **A late Owner message.** The Owner Channel Conversation also keeps the latest send time of an Owner message (`latest_owner_sent_at`). An Owner message with an earlier send time arrived late, so it clears the newest message, and the next reply quotes. Owner messages with the same send time (the same second) keep their arrival order, as the Burst does. They are in one Burst and get one combined answer. If code cleared the newest message for them, the replies to quick Bursts would quote again. This decision removes those quotes.
- **Quote only when needed.** A text reply to an Owner message quotes that message only when it is not the newest message. When the newest message is not known, or code cannot read it, the reply quotes. The check compares ids for equality, not their order, so it does not depend on how a Channel numbers messages.
- **One place records sends.** A Channel layer (`newestMessageChannel`) wraps the Channel of a Turn and records each send. Code that sends does not record by itself, so a new send path cannot forget it.
- **A reaction is the usual answer to an acknowledgement.** The prompt and the `react` description tell the model when to react. This is for "ok", "good", "thanks", news that a task is done, and a thing that it saved. A question, a request that it could not do, and a failure still get a text. The guardrails of 0023 do not change.
- **Silence only for a closing message.** `stay_silent` is for a message that is itself a close, such as only an emoji or a thumbs up. A reaction to it would only repeat it. The guardrails of 0021 do not change.
- **The model sees the allowed reactions.** The Channel gives `reactionChoices`, and the reply Turn lists them in the reaction section of its system prompt. The model picks one that fits the message and changes it from message to message. `allowedReaction` and `defaultReaction` stay as the backstop.

## Why

Code knows what came between the Owner message and the reply, with two known exceptions. A message can arrive during the HTTP send. An agent message can go out while the webhook of an earlier Owner message is still on its way. Apart from these, code decides the quote without the model. Recording at the Channel boundary keeps the rule correct for every send. Code clears the id after a send that is not confirmed and after a late Owner message. Then such an error gives one quote too many. It does not give a reply with no quote that answers an older message.

## Revisit if

- The Owner still sees quotes they did not need, or misses a quote. Read the Journal and the Telegram message ids of that exchange.
- Two weeks after this ships (2026-12-14), the Traces show that the model reacts to questions, or picks the same emoji most of the time.
- A second Channel numbers or edits messages in a way that makes "the newest message" unclear.
- A deploy is rolled back and then upgraded again. The older version does not record the newest message. After the upgrade, one reply can miss its quote. Then clear `newest_message_id`. Also set `latest_owner_sent_at` to the send time of the latest stored Owner message.
