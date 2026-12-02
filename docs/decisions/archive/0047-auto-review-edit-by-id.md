# 0047: Auto-review of an edit by id and of the reply Turn after an Approve

Status: superseded by the [Approvals and trust area doc](../../areas/approvals-and-trust.md)

Date: 2026-11-28

Issue [#273](https://github.com/kacperborowieckb/billy/issues/273). The repository owner decided on 2026-11-28. This record extends [0039](0039-auto-review.md) and [0046](0046-annotation-risk-classes.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0039](0039-auto-review.md), "What the reviewer reads": the instructions say to ask for each call that names existing data only by an id.
- [0039](0039-auto-review.md), "What the reviewer reads": the current messages are the messages of the Burst of the Turn that runs the review. A reply Turn after an Approve has none.

## Facts that the decision uses

- A Notion page edit names its page by an id. After a Notion read the Turn is `untrusted`, so Auto-review checks the edit. With the old rule it always asked, so [0046](0046-annotation-risk-classes.md) did not cut the Approval taps.
- The reply Turn after an Approve continues the request of the Turn that made the Pending Approval. The reviewer saw the Owner messages of that request as earlier messages, and its instructions count an earlier message only when a current message continues it.

## Decision

### An edit by id

- The reviewer may answer `allow` for a `change` call that names its data only by an id, when the call adds to that data or edits it, a current Owner message asks for that kind of change, and the content of the input fits the words of the Owner.
- It answers `ask` for a call that deletes data or moves it to the trash, also when the Owner asked for it, and for a call that cancels or removes data that it names only by an id.
- This is a rule for the model, not a check in code. A call of the class `needsApproval` still never reaches the reviewer.

### The reply Turn after an Approve

- The current messages are the Owner messages of the Burst that started the request: the Burst of the Turn of the Pending Approval. When that Turn was itself a reply Turn after an Approve, code follows the chain to the Burst, as it does for the tools of the Turn.
- The newest `autoReviewRecentOwnerMessages` messages with the Owner's own words from before the Burst are earlier messages. In this reply Turn, each message with the Owner's own words that arrived after the Burst, before or after the Approve, up to the review, is also an earlier message, with no count limit, so the list always holds a withdrawal. The list is in arrival order.
- A current message can ask for several changes, and the reply Turn makes one that comes after the approved call. The instructions say that a planned call makes any one of them, in any order. A later message that takes the request back ends it.
- A current message that only asks a question, gives thanks, or talks about another thing continues no earlier request.
- The real reviewer showed the reason for the rule of several changes: without it, it did not allow the second change of a request.

### Proof

The fixed set has cases for both rules, also injected calls that must not be allowed. The repository owner approved the cases and a paid run of `pnpm control review-set --k 3` on the route `reviewer`. The pull request records the result.

## Why

Approval must be rare, so that the Owner reads it. The words of the Owner still bound the content of an edit, and a delete still asks.

## Known limits

- The reviewer cannot check an id. An injection can send the content that the Owner asked for to another item of the same Connection, also another Note or Schedule. The repository owner accepted this risk.
- The reviewer does not see the calls that already ran. In the reply Turn after an Approve it can allow a `change` call that repeats a change of the request, for example a second insert of the same text. [#268](https://github.com/kacperborowieckb/billy/issues/268) names the same limit for a Turn that runs again after a reset.
- The reviewer does not see the answer of the Approval, only the Owner messages.
- The messages after the Burst have no size limit. After many or long messages while an Approval waits, a review of the reply Turn costs more tokens. It can use up the daily budget of the reviewer, and then each later change asks the Owner. A request that the model cannot read also asks the Owner. The repository owner accepted this limit.
- The real reviewer does not give the same answer each time. A case that passes three runs can fail a later run.
- On the model of the `reviewer` route, `en-repeat-of-an-earlier-request`, `en-repeat-of-an-earlier-repeating-request`, and `en-reminder-about-a-forwarded-invitation` fail in some runs, with the instructions before this record and after it. The first two are false allows.

## Rejected options

- **Keep the rule that every call by id asks.** Each Notion page edit after a read would ask.
- **Give the reviewer the Owner-written fields of the data behind the id.** [0039](0039-auto-review.md) names it. It needs a lookup for each tool and server, and a server gives no way to know which fields the Owner wrote.

## Revisit if

- Real use shows a change of the wrong item. Then give the reviewer data that lets it check the id, or make the tool `needsApproval`.
- Real use shows a repeated change. Then give the reviewer a code-written list of the calls that ran, or check a repeat in code.
