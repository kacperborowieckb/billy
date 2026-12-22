# 0127: A private addition that the Owner asked for needs no tap

Status: accepted

Date: 2026-12-21

Issue [#1062](https://github.com/kacperborowieckb/billy/issues/1062), part 4 of spec [#1058](https://github.com/kacperborowieckb/billy/issues/1058). The repository owner approved the spec. A rule that the spec does not decide has the mark "chosen in this record". Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Approvals and trust](../areas/approvals-and-trust.md#private-additions) and [MCP Connections](../areas/mcp-connections.md#private-additions).

It supersedes in part [0105](0105-auto-review-has-two-jobs.md): Auto-review has a third job. It supersedes in part [0102](0102-gate-decides-by-value-source.md) decision 3: a `Lasting` call can run with no tap when it is a private addition.

## Decision

**A private addition that the Owner asked for runs with no tap, also with no Undo.** It reaches no other person, changes no existing data of the Owner except an item that Billy made, and the Owner can delete it in the service. The first use is a Gmail draft.

1. **The Reviewed Profile declares it** (`privateAddition`). The gate names no service and no tool ([0103](0103-no-tool-exceptions-in-the-gate.md)). A tool with no declaration keeps its rule.
2. **Only in a run with Owner words that can ask the Owner.** In a run that Billy starts, the same call is a Proposal.
3. **The Receipt names the item**, with its link when the service gives one. It has no Undo button when there is no reviewed inverse.
4. **It is never a send.** A mail still leaves only with a tap on its card ([0126](0126-a-mail-needs-one-tap.md)).

### Rules chosen in this record

- **A third job of Auto-review finds the request.** Most drafts follow a read of a mail, and the text of a mail can ask for a draft. Code cannot see in the Owner words who asked. So when the run read outside text, the reviewer answers one question: did the Owner ask for this item? It gets only Owner messages and the planned call. Each failure gives the card.
- **The check also takes the place of the source rule** for a private addition. The source rule stops text of one service from going to another place without the Owner. A private addition goes to an account of the Owner and to no other person. Without this, each Owner with two Connections would get a card for each draft.
- **Only a change of Billy's own, unchanged item runs with no tap.** Billy keeps the id and the version of each item that it made, and reads the version again before a change, and once more right before the write. When the Owner changed the item, or code cannot read it, the change gets a card. Reason: `update_draft` replaces text and removes attachments, and there is no Undo.
- **Only the declared arguments.** HTML, an attachment, or a signature gives a card.
- **It does not count toward the change limit.** The Owner asked for it.
- **"Saved" only when the service confirms it.** The Receipt line needs the id of the Outcome declaration.

## Rejected options

- **A card for each draft.** It protects nothing, and it teaches the Owner to tap without reading.
- **An exception for Gmail in the gate**, because of [0103](0103-no-tool-exceptions-in-the-gate.md).
- **No check after outside text.** A mail could then put drafts in the mailbox of the Owner.
- **A card for each draft after outside text.** Almost each draft answers a mail, so almost each draft would need a tap.
- **`Undoable` with a delete as the inverse.** Gmail has no tool that deletes a draft.

## Revisit if

- The reviewer lets a draft through that the Owner did not ask for, or often asks for one that the Owner did ask for.
- [#1066](https://github.com/kacperborowieckb/billy/issues/1066) shows that Gmail does not give a draft a new `messageId` for each change. Then code cannot see an edit of the Owner, and each change of a draft must get a card.

## Rollback

Remove `privateAddition` from `update_draft` and set its kind to `blocked`. Set the kind of `create_draft` to `destructive`: each draft then gets a card, and Save as draft on the mail card still works. The table `mcp_own_items` can stay.
