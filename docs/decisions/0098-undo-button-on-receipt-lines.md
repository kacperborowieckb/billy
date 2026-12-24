# 0098: A Receipt line of an undoable change has an Undo button

Status: superseded by [0141](0141-messages-show-no-receipt-lines-and-no-control-buttons.md). A press on an Undo button of an earlier message still works as this record says.

## Decision

This record changes one sentence of [0071](archive/0071-receipts.md) that the [Receipts and undo area doc](../areas/receipts-and-undo.md) keeps: "A Receipt has no button." The model still never writes or changes a Receipt.

- A message with a Receipt has one Undo button for each undoable line that it shows, in Telegram and in the app.
- A tap is an Inbox Event of the Owner. Code runs `undo_receipt_item` for that item with the Trust Level `owner`, so no Auto-review and no model call run.
- After the undo, code edits every copy of the message: the line says "Undone" and its button is gone.

## Why

The Owner had to name a change in words to undo it. The button names exactly one stored item, and the Channel Identity of each press is checked before the press reaches the Personal Agent, so the tap is the Owner's own act. Auto-review of an undo in an `untrusted` Turn only asks if the Owner asked for it ([0080](archive/0080-undo-in-an-exposed-turn.md)), and a tap answers that.

## Considered options

- **Review the tap like an undo in an `untrusted` Turn.** The reviewer has no Owner words to read, so it would refuse every tap.
- **Send a model Turn with the text "undo that".** The model could pick another item, and each tap would cost a model call.
