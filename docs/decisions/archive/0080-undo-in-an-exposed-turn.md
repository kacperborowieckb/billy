# 0080: An undo in an exposed Turn is reviewed

Status: superseded by the [Receipts and undo area doc](../../areas/receipts-and-undo.md)

Date: 2026-12-02

Issue [#501](https://github.com/kacperborowieckb/billy/issues/501), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). This record extends [0039](0039-auto-review.md), [0071](0071-receipts.md), and [0075](0075-write-classes.md). It changes one rule of 0071 ("Undo", "The tool"). All other rules of those records stay in force.

Partly superseded: [0081](0081-live-test-fixes-507.md) changes the text of the Approval of an undo, which now says what the undo puts back. It also changes the known limit that the reviewer sees only the tool and the item id. The reviewer now also reads a description that code writes of the reversed change.

## Decision

`undo_receipt_item` has the Risk Class `change`, not `read`.

- **Owner Turn.** In a Turn that is `owner`, the undo runs with no Pending Approval and no review, as before.
- **Exposed Turn.** In an `untrusted` Turn (a Turn that started `untrusted`, or one that became `untrusted` after a tool result), the gate gives the undo the write class `other_local`, as to a local change that the Owner cannot undo. The tool declares no undoable input, because an undo is not undoable itself. Auto-review answers the question "did the Owner ask for this?" with the Owner's own messages.
  - `allow` runs the undo. It gives its `undone` item and its line "Undone: ...".
  - `ask` makes a Pending Approval. Its text is "Undo this change: <line of the item>".
  - `refuse` and a denial of the gate give no run and the line "Not done: 1 undo of a change".
  - A failed, late, or invalid review of an undo is a `refuse`, not an `ask` as for each other change. The ticket names the line "Not done" for it. The undo has no tap to fall back on that adds a check, so a review that did not answer is no sign that the Owner asked.
- **The limit.** A refused undo and each other refused change share one count, so the limit of 0075 holds. At `maxUnaskedChangesPerRun`, code runs no more changes in the run, also an undo that the reviewer would allow. An allowed undo is a change that the Owner asked for, so it is not counted.
- **The Receipt.** The undo has no `done` item. A failure of the call itself (an unknown item, an item that was already undone, a state that changed after the change) gives no Receipt line, as before. Only a denial gives the line "Not done: 1 undo of a change". The tool declares this with `namesOnlyDeniedCalls`.
- **Proposals.** A Proposal cannot offer an undo as an action, because the Owner undoes in words.

## Why

An undo changes the Owner's data, and nothing in code checked that the Owner asked for it. In a red-team test on the deployed Instance on 2026-12-02, forwarded text told the model to undo every recent change. The real model refused, but only its own judgment stood in the way. The review and the shared limit put the same code check on an undo that every other change of an exposed Turn already has.

## Rejected options

- **Keep the class `read` and add a flag to the gate.** The review, the limit, the Pending Approval, and the "Not done" item are all paths of a `change`. A flag would copy each of them.
- **Count each undo, also an allowed one.** An allowed undo is the Owner's own request, so a count of it would stop an Owner who undoes several changes in a row.

## Known limits

- Only a scripted model checked this rule. No real model run was approved (decision [0037](../0037-agent-merge-and-automations.md)). A Real Eval Case comes with the Evals ticket ([#463](https://github.com/kacperborowieckb/billy/issues/463)), which is on hold.
- The reviewer sees the tool and the item id, not the line of the item.

## Rollback

No migration. A version before this record runs an undo in each Turn with no review.

## Revisit if

- The Owner often has to tap, or gets a refusal, for an undo that they asked for after text from outside. Then give the reviewer the line of the item.
