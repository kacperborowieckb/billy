# 0052: A Side Session run sends a Proposal

Status: accepted

Date: 2026-11-30

Issue [#377](https://github.com/kacperborowieckb/billy/issues/377), spec [#288](https://github.com/kacperborowieckb/billy/issues/288). This record builds on [0027](0027-actions-and-approval.md), [0036](0036-mcp-connections.md), and [0040](0040-source-connections.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0027](0027-actions-and-approval.md), "Scope": only Owner message Turns create Pending Approvals.
- [0036](0036-mcp-connections.md), "Side Sessions (#153)": `call_mcp_tool` in a Side Session accepts only `read` calls, and every other call is `blocked` for the gate.
- [0015](0015-scheduled-task-turn.md), "Tools": a Scheduled Task Turn gets no tool that writes.
- [0034](0034-architecture-review-changes.md), "A Side Session follows its Trust Level": a Side Session cannot ask the Owner for Approval.

It answers the "Revisit if" of [0032](0032-pending-approval-keeps-its-trust.md) (a Pending Approval can come from a Turn that is not an Owner message Turn) and of [0015](0015-scheduled-task-turn.md) (a Scheduled Task needs a tool that writes).

## Decision

- **Term.** A **Proposal** is a Pending Approval that a Side Session run sends to the Owner without an Owner request.
- **Who can propose.** A Scheduled Task Turn of a Schedule that the Owner set. A Proactive Turn (the Brief and a Follow-up) does not propose yet ([#375](https://github.com/kacperborowieckb/billy/issues/375)).
- **One gate.** `call_mcp_tool` in a Side Session uses the normal gate and the normal Risk Classes. It has no read-only access of its own. A **write** is a call that is not `read` and not `blocked` and that sends data to an outside destination.
- **A write never runs without a tap.** No Trust Level, Risk Class, or reviewer answer changes this. In an `owner` run of a Turn that can propose, the gate asks the Owner for a `change` call, a `needsApproval` call, and a call that a rule of the MCP Catalog raises, and that Approval is the Proposal. This is also true for a `change` call that an `owner` Owner message Turn runs at once.
- **Otherwise denied.** In an `untrusted` run, and in a Turn that cannot propose, the gate denies a write with the reason of a `blocked` call, and no draft exists. Auto-review does not see it. Proposals in `untrusted` runs come with [#374](https://github.com/kacperborowieckb/billy/issues/374).
- **Trust Level of the decision.** The gate reads the current Trust Level of the run. By [0029](0029-untrusted-tool-results.md), a write in the same model step as the first untrusted result is decided with the level from before that step, because the model wrote the call before it saw the result. The Pending Approval then keeps `untrusted` ([0032](0032-pending-approval-keeps-its-trust.md)).
- **Other calls do not change.** Local tools, `search_web`, and MCP reads keep the Side Session rules of [0034](0034-architecture-review-changes.md), [0039](0039-auto-review.md), [0040](0040-source-connections.md), and [0051](0051-web-search.md). A Side Session still makes no Server Question for a read call ([0050](0050-server-questions.md)).
- **Limit.** `maxProposalsPerRun` of the Behavior Config (3). Code counts the drafts of the run. It refuses a Proposal over the limit with a reason that code writes, and no draft exists.
- **Delivery and expiry.** A Proposal uses the draft path of every Pending Approval ([0027](0027-actions-and-approval.md), [0028](0028-approval-requests-in-telegram.md)). The draft opens only when the Delivery of the run is `Sent` or `Unconfirmed`. A failed send or a failed model call deletes the drafts. It expires `pendingApprovalExpiryMillis` after the draft.
- **No silence.** A Side Session has no `stay_silent` and no `react` tool, so a run with a Proposal sends its message with the buttons. The outcome rule of [0021](0021-outcome-tools.md) also refuses silence while a call waits for Approval.
- **Origin.** A Proposal stores the origin `SideSessionRun` with the Event of the run. After an Approve, code runs the stored call once and starts the reply Turn in the main Conversation with the stored Trust Level.
- **Write-back** ([#376](https://github.com/kacperborowieckb/billy/issues/376)). The line that code writes about the run gets one part for each Proposal of the run that waits: `proposed, waits for the Owner's answer: <Approval line>`. The Approval line is the summary that code writes. It is never model text, and it holds no text of a server ([0049](0049-owner-summary-from-service-reads.md)). It can hold values of the tool input, so the Write-back is `untrusted` when the Proposal is. The status line of an `untrusted` Pending Approval still names no summary ([0033](0033-prompt-and-conversation-architecture.md)). The Write-back can name it, because the mark of [0038](0038-conversation-tool-history.md) covers the row. A run that wrote no Write-back, for example after a send that code cannot confirm, adds none for its Proposals. A Proposal that has its answer before code writes the Write-back after a reset is left out, because the status line of the answer is in the history.

## Why

The product promises that Billy starts the conversation when it can help, and does the work. A scheduled run could only name a problem. A Proposal offers the fix with one tap. The Owner is not present, so a write that no person saw must never run, also in a run that read nothing from outside, and also when a reviewer model allows it. The gate stays the one place that decides every call.

## Rejected options

- **Run a `change` call of an `owner` run at once.** A scheduled run would change data in a service while the Owner is away.
- **A separate propose tool.** The model would have two ways to make one call, and the gate already knows when the Owner is absent.
- **A setting that lets a Scheduled Task write with no tap.** No Owner asked for it.
- **A limit that code counts in storage.** Recovery deletes the drafts of a run that did not send, so the count of the running Turn is enough.

## Rollback

No new stored format. A version that stores the origin of a Pending Approval ([#373](https://github.com/kacperborowieckb/billy/issues/373)) can run an approved Proposal.

## Revisit if

- A scheduled run reaches the limit in normal use.
- Owners want an expiry for each tool, for example at the start of an event.
- A local tool needs a Proposal.
