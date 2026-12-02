# 0054: The Write-back names each Proposal that waits

Status: superseded by [0083](../0083-proposals-and-choices.md)

Date: 2026-11-30

Issue [#376](https://github.com/kacperborowieckb/billy/issues/376), spec [#288](https://github.com/kacperborowieckb/billy/issues/288). This record extends [0033](../0033-prompt-and-conversation-architecture.md), [0038](../0038-conversation-tool-history.md), and [0052](0052-proposals.md). All rules of the named records stay in force.

## Decision

- **The part.** The line that code writes about a run in its Write-back gets one part for each Proposal of the run that waits: `proposed, waits for the Owner's answer: <Approval line>`.
- **The Approval line.** It is the summary that code writes at the draft. It is never model text, and it holds no text of a server ([0049](../0049-owner-summary-from-service-reads.md)).
- **Trust Level.** The Approval line can hold values of the tool input. So the Write-back is `untrusted` when one of its Proposals is `untrusted`. The status line of an `untrusted` Pending Approval still names no summary (0033). The Write-back can name it, because the mark of 0038 covers the row.
- **When code reads it.** Code reads the Pending Approvals of the run when it writes the Write-back, so recovery after a reset uses the same path. A deleted draft adds nothing. A Proposal that has its answer at that time is left out, because the status line of the answer is in the history.
- **No Write-back.** A run that writes no Write-back, for example after a send that code cannot confirm, adds no part.

## Why

The Owner can ask about a Proposal in a later message, for example "why do you want to move it?". Without the part, the Conversation holds only the text that the model sent, and no exact call.

## Rejected options

- **The Owner summary.** It can hold text of a server.
- **The id and the tool for an `untrusted` Proposal.** The model could not say what it proposed. The row already has the mark that protects the next Turns.
- **A part for each draft in the steps of the run.** The steps hold no summary, and a deleted draft would stay in the line.

## Rollback

No new stored format. A stored Write-back is plain text.

## Revisit if

- The Approval lines make Write-backs so long that Compaction runs much more often.
- An unconfirmed send is common enough that Owners ask about a Proposal that the history does not hold.
