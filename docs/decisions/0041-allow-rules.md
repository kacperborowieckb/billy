# 0041: An Approve allows the same tool for 30 minutes

Status: superseded by [0046](0046-annotation-risk-classes.md)

Date: 2026-11-28

Issue [#253](https://github.com/kacperborowieckb/billy/issues/253), spec [#255](https://github.com/kacperborowieckb/billy/issues/255). The repository owner decided the allow rule on 2026-11-28. This record extends [0027](0027-actions-and-approval.md), [0028](0028-approval-requests-in-telegram.md), and [0039](0039-auto-review.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0027](0027-actions-and-approval.md), "The gate": a `needsApproval` call always needs Approval.
- [0036](0036-mcp-connections.md), "Approval": `needsApproval` always asks.
- [0039](0039-auto-review.md), "When the reviewer runs": a `needsApproval`-class call always asks the Owner, and the reviewer never sees it.

## Facts that the decision uses

- Each write to a connected service asked the Owner. Ten edits were ten taps, and an Owner who taps all the time stops reading.
- The reviewer of 0039 reads only the messages of the Owner and the planned call.
- A write to an external service can be hard to take back, and a delete more so.

## Decision

### The rule

- An **allow rule** covers one tool of one Connection for one Owner. It holds the fingerprint of the tool definition (0036, "Pinned tool definitions"), the instant at which it ends, and its id, which is the id of the Pending Approval whose Approve press started it.
- The rule lasts `allowRuleMillis` of the Behavior Config (first value 30 minutes) from the instant at which the Inbox got the press.
- An Approve press on a `needsApproval`-class MCP call starts the rule in the transaction that records the answer. It starts also when the approved call then fails. It starts only when the definition at the press is the one of the draft: the Pending Approval stores the fingerprint that a rule of its call would hold (the column `allow_rule_fingerprint`), and an empty value starts no rule. A later Approve of the same tool replaces the rule, so the time starts again.
- A Reject of a call of that tool ends the rule. An expired Pending Approval changes no rule.
- A rule also ends when its time passes (the alarm), when the stored definition of its tool changes or goes away, and when its Connection is removed.

### Calls that start no rule and run under none

- A tool with `destructiveHint`.
- A delete or trash call. The MCP Catalog marks it with `deletion`: `Always` for a tool, or `WhenSet` with the name of an argument that makes a call delete content (also nested; every value but `false` counts). The Notion entry marks the page, database, and comment deletes, the calendar cancel, the version restore, the Folder update, the data source update, and a page update with `allow_deleting_content`.
- A tool that the MCP Catalog does not list. The Catalog cannot say whether it deletes.
- A tool whose definition differs from its pin. A listed tool with no pin can have a rule, which is bound to the definition of the draft and the press.

### The gate

- The source rule of [0040](0040-source-connections.md) comes first: in an `untrusted` Turn, a call to a Connection that is not a source asks the Owner, with no review.
- Then a call that a rule can cover, in a Turn that can ask the Owner, goes to the reviewer when a rule is active for its Connection, tool, and definition. This holds in an `owner` Turn and in an `untrusted` Turn.
- Only `allow` runs the call, and only when the same rule is still active after the review. Code reads the rule again before the call runs. A call whose rule ended before it ran, for example during the review of a later call of the same model step, becomes a Pending Approval with no new model call, as a call with no rule.
- Every other answer, also a failed, late, or invalid review and a spent budget, gives the Pending Approval of a call with no rule: no reason of the reviewer, and the same Approval message.
- These reviews do not count for the refusal limit of 0039, so the reply of the Turn is the same as with no rule. They use the daily token budget of the reviewer.
- When a Turn reached the refusal limit, no call runs under a rule, also a call of the same model step that the reviewer allowed before.
- A Side Session never uses a rule: it gets only `read` calls, and it cannot ask the Owner.

### What the Owner sees

No new button and no new text. The Approval message, its status line, and the replies of code do not change. The only difference is that the tool does not ask again. No chat command ends a rule.

### Records

- `AllowRuleStarted` (the rule, the Connection, the tool, the end instant) and `AllowRuleEnded` (the reason: `expired`, `rejected`, `replaced`, `definition_changed`, or `connection_removed`).
- `McpToolCalled` and `AutoReviewed` of a call under a rule hold `allowRuleId`.

## What follows

- The rules are in the table `allow_rules` of the Personal Agent, one row for each Connection and tool. A rule that ends is deleted, and the Journal keeps its history.

## Known limits

- A rule covers a tool, not a target. After an Approve for one page, the same tool can change another page with no button when the reviewer allows it.
- The reviewer is the one of 0039, with no change of its instructions. They say to ask for a call that names data only by an id, and for a change that only an earlier message asked for. The reply Turn that answers an approved call has no current Owner message. So the real reviewer can answer `ask` often, above all there. The tests use a fake reviewer, and no run measured the real one.
- The deletion mark is by tool name and argument name. An edit that removes text with no marked argument is not a delete for this rule.
- A reset during a call under a rule can let the resumed Turn make the call again, as for a `change` call that Auto-review allowed. The reviewer has no record of the first call.
- The call that first connects the MCP Hub after a server change still uses the old definition (0036, [#265](https://github.com/kacperborowieckb/billy/issues/265)).
- The system text and the description of `call_mcp_tool` still say that such a call waits for Approval. The tool result says what happened.

## Why

The tap stays where it protects most: the first write, each delete, each changed definition, each call to a second service, and each write that the Owner did not ask for. The 30 minutes cover one piece of work. The reviewer must agree because a rule alone would let text from outside make writes with the same tool.

## Rejected options

- **An "Allow for 1 hour" button.** The repository owner chose no new button.
- **A status line that names the end time, and a line in the reply for each call under a rule.** The repository owner rejected both signals.
- **A permanent "always allow".** A forgotten rule stays an open door.
- **A rule with no review.** Text from outside could then write.
- **A rule for a tool that the Catalog does not list.** A new delete tool of a server would run with no tap.
- **Only pinned definitions.** The Notion tools have no pin yet ([#263](https://github.com/kacperborowieckb/billy/issues/263)), so the rule would do nothing there.

## Revisit if

- The number of taps is still a problem. Then look first at the answers of the real reviewer under a rule.
- A write under a rule was not what the Owner asked for.
- A server adds a way to delete that the marks do not see.
- The pins of #263 are in place. Then consider rules only for pinned definitions.
- A typed yes ([#162](https://github.com/kacperborowieckb/billy/issues/162)) comes.

## Rollback

A version before this decision cannot read the Journal Entries `AllowRuleStarted` and `AllowRuleEnded`, so a rollback to it stops the recovery of an Event that has one and is not settled ([0024](0024-reaction-plan-on-reply-planned.md) and [0025](0025-restart-mid-turn.md) name this risk). The rollback plan: fix forward, or roll back only to a version that reads the Entries. An earlier version does not read the new table or the new nullable column of `pending_approvals`. No production Instance exists ([#190](https://github.com/kacperborowieckb/billy/issues/190)), so no stored Entry can meet an earlier version today.
