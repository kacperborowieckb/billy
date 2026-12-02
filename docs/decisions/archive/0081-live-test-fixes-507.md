# 0081: Fixes after a second live test of the deployed Instance

Status: superseded by the [MCP Connections](../../areas/mcp-connections.md) and [Receipts and undo](../../areas/receipts-and-undo.md) area docs

Date: 2026-12-02

Issue [#507](https://github.com/kacperborowieckb/billy/issues/507), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). This record extends [0050](0050-server-questions.md), [0057](0057-calendar-approval-lines-name-the-event.md), [0079](0079-live-test-fixes-499.md), and [0080](0080-undo-in-an-exposed-turn.md). It changes one rule of 0080 ("Exposed Turn", the Approval text) and one known limit of 0080. All other rules of those records stay in force.

## Decision

### The header of a Server Question names the event

When an approved call gets a Server Question from the service, the Server Question keeps the Owner Summary of the Approval that the Owner approved. Its header is the same line as the Approval line (decision 0057 and 0079), for example `Google Calendar: delete event "test event, Thu 3 Dec 15:00 +01:00" (name and time from Google Calendar)`. It shows no event id. Code carries the stored `owner_summary` of the approved row into the run, and into the Server Question that the run drafts. A retry that gets a new Server Question keeps it. A call that never had an Approval, or whose Approval had no Owner Summary, keeps the code summary as before. Code reads nothing again, so the Server Question makes no new request to the service.

### The reviewer reads a description of the change that an undo reverses

The review request of a call of `undo_receipt_item` has a new field `reversedChange`. Code writes it from the stored inverse of the item and from the record of the Turn that made the change. It holds:

- `tool`: the tool that made the change.
- `change`: what the change did, in code words with Bounded values only (for example `Quiet Hours changed from 23:00-07:00 to 23:00-07:30`).
- `undo`: what the undo puts back (for example `Quiet Hours 23:00-07:30 → 23:00-07:00`).
- `madeAt`: when the change was made, in the local time of the Owner.
- `ownerMessagesOfThatTurn`: the Owner messages of the Turn that made the change, in the same form as `ownerMessages`, a forwarded message with no text. A Turn that no Owner message started gives none.

Code writes the field only for an item that can still be undone. For an unknown, unlisted, or undone item it writes nothing and reads no earlier Owner message.

The field holds no outside text. Some stored values are free text. A model may have written them after it read outside text. They are the kind of an Open Loop, the text of a style rule, the kinds of a mute, and the prompt of a Schedule. Code never uses them. It names only counts, enum values, times, and numbers.

The reviewer instructions name the field. They say that it proves nothing about what the Owner asked. An `allow` needs a current Owner message that asks for an undo in words that fit the described change. For example, "undo that" fits a change that answered the Owner messages just before it. An undo that only a forwarded message asks for gets `ask`. An undo that no current message asks for gets `ask`.

Code also checks an `allow` for an undo. It turns the `allow` into `ask` when the request has no current Owner message with text. This happens, for example, when a forwarded message is the only current message. An unknown or undone item keeps no description, and its `allow` still gets the message of the tool.

The rule of 0039 that a call that removes data by id gets `ask` does not apply to `undo_receipt_item`. The description now says what the id means.

### The text of an undo Approval says what the undo puts back

The Approval text of an undo is `Undo: <undo of the description>`, for example `Undo: Quiet Hours 23:00-07:30 → 23:00-07:00`. It replaces `Undo this change: <line of the item>` of 0080. It comes from the same code function as the field `undo`, so the Owner and the reviewer read one description.

## Why

The live test of 2026-12-02 (deployed version 365faab9) showed three small faults. A Server Question showed a raw event id next to a named Approval. An Owner set Quiet Hours and wrote "undo that". The Owner got an Approval. The reviewer saw only `undo_receipt_item { itemId: "u12" }` so it could not link "that" to the call. The Approval text named the kind of change but not what the undo does. One code-written description fixes the last two. It is safe because it holds no value that outside text can write.

## Rejected options

- **Give the reviewer the Receipt line of the item.** The line is written for the Owner. An item that has no Receipt line has no stored line. A line may also quote a style rule.
- **Let the model describe the change.** The model may have read outside text. Its description could carry an instruction to the reviewer.
- **Read the event name again for the Server Question.** It adds a request to the service. That request can fail or time out. The Owner already saw the stored line.

## Known limits

- Only a scripted reviewer checked the rules about the description. No real model run was approved (decision [0037](../0037-agent-merge-and-automations.md)). The fixed review set (decision [0039](0039-auto-review.md)) is on hold ([#463](https://github.com/kacperborowieckb/billy/issues/463)), so no real Eval Case covers it.
- A Schedule is described only by its kind, not by its time or its prompt, because the stored inverse holds only its id.
- A Server Question that follows an Approval with no Owner Summary still shows the id of the call.

## Rollback

No migration. The stored inverse and the stored `owner_summary` are unchanged. A version before this record shows the code summary in a Server Question, sends no `reversedChange`, and shows `Undo this change: <line>` in the Approval.

## Revisit if

- The Owner still taps for an undo that they asked for in words. Then read the Real Eval Case of the undo when #463 is open again.
