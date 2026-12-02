# 0061: Auto-review checks each action of a Choice

Status: superseded by [0083](../0083-proposals-and-choices.md)

Date: 2026-11-30

Issue [#400](https://github.com/kacperborowieckb/billy/issues/400), spec [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0039](../0039-auto-review.md), [0055](0055-auto-review-of-proposals.md), [0058](0058-choice-proposals.md), [0059](0059-choice-menus.md), and [0060](0060-choice-with-several-actions.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0039](../0039-auto-review.md), "When the reviewer runs": a `needsApproval`-class call never goes to the reviewer. An action of an `untrusted` Proposal goes to it, also in an Owner message Turn.
- [0039](../0039-auto-review.md), "What the reviewer reads": no text that the model wrote. For an action of a Choice, the reviewer also gets the name of the Choice.
- [0055](0055-auto-review-of-proposals.md), "Auto-review first": code reviews one call for each Proposal, and `refuse` makes no draft. A Proposal that `make_proposal` makes gets one review for each action, and `refuse` removes only the Choice of that action.
- [0055](0055-auto-review-of-proposals.md), "Limit": code checks `maxProposalsPerRun` before the review, also for `make_proposal`. The rest of the rule stays.
- [0058](0058-choice-proposals.md), "Untrusted Turns": code refuses `make_proposal` when the Trust Level at the draft is `untrusted`.
- [0059](0059-choice-menus.md), "One refusal": one refused Choice refuses the whole call. A refusal of a check of code still does. A refusal of the reviewer does not.
- [0060](0060-choice-with-several-actions.md), "Draft": one refused action refuses the whole call. A refusal of a check of code still does. A refusal of the reviewer removes only the Choice of the action.

## Decision

- **When.** When the Proposal that `make_proposal` makes stores the Trust Level `untrusted`, code reviews it before it stores anything. This is true in each Turn that can use the tool. A Proposal that stores `owner` gets no review.
- **Order.** All checks of code come first, for all Choices. Then code reviews the actions one at a time, in the order of the Choices and of their actions. A Choice with no action runs nothing, so it gets no review.
- **Input.** The reviewer gets what 0039 names, for the tool and the frozen input of one action, and the name of its Choice. The name has the markers of Untrusted Content, and the instructions of the reviewer say that it is data. The reviewer gets no code summary, no Owner Summary, no other Choice, no tool result, and no other text of the model. The instructions say to refuse a name that says another thing than the call does.
- **`refuse`.** Code removes the Choice and reviews no later action of it. The tool result names the button that is not offered and gives the reason. When no Choice with an action stays, code stores nothing.
- **`ask`.** The Choice stays. The message has one reason line for each Choice that asks, in the order of the Choices. The line holds each different reason of the actions of the Choice. When the message offers more than one Choice with an action, code writes the name of the Choice before its reasons. The lines go in the one reason value of the Pending Approval. When the code lines and the reason lines are longer than 3900 characters, code cuts each reason line to the same share of the room. It never cuts a code line. A failed, late, or invalid review and a spent budget are `ask` with no reason.
- **`allow`.** The Choice stays. No answer of the reviewer runs a call.
- **Refusal limit.** Each `refuse` counts against `autoReviewMaxRefusals`. When the count reaches the limit, code reviews no more actions, stores nothing of that Proposal, also a Choice that the reviewer allowed before, and sends the fixed line of 0039.
- **Expiry and buttons.** The expiry and the button layout come from the Choices that stay.
- **A run that can only propose.** A direct write of such a run still gets one review (0055). A call of `make_proposal` in it gets no review of its own, only the reviews of its actions.

## Why

A Proposal arrives unasked, and its button has a name that the model wrote. A name that says one thing and an action that does another works like phishing. Only a reviewer that reads both can see it. A refused Choice removes only itself, so one planted button does not take the useful ones with it. The limit still stops a Turn that plants several.

## Rejected options

- **One review of the whole `make_proposal` call.** One planted action would drop each Choice, and the model would not know which one.
- **One review for each Choice with all its actions.** The review request and the fixed set describe one planned call.
- **Only the first reason.** The Owner would not see why the reviewer asks about another button.
- **One line for each reason of each action.** A Proposal can hold 50 actions, so a long message would cut each line to a few characters.
- **A stored reason for each Choice.** It needs a new field of the offer and a second rule that removes the reasons after the answer. One reason value already goes away then.
- **A refusal of a Proposal whose reasons do not fit.** The length of a reviewer answer would then drop a good offer.
- **Reviews at the same time.** The refusal limit could then not stop a later review.

## Known limits

- The name is model text. It can try to steer the reviewer. The tap of the Owner and the code lines stay the protection.
- The reviewer sees a call that names data only by an id. It cannot see if a name fits that data.
- A Proposal can hold 50 actions, and the reviews run one after the other. A late review costs up to `autoReviewTimeoutMillis` (45 seconds), so a reviewer that does not answer holds the Turn that long for each action.
- No real model run measured the answers of the reviewer for a Choice. The instructions of the reviewer changed, so the next run of the fixed set tests them ([0037](../0037-agent-merge-and-automations.md)).

## Rollback

No new stored format. A version before this record refuses `make_proposal` in an `untrusted` Turn. It does not remove a Proposal that already waits: the Owner can answer it until it expires.

## Revisit if

- A real model run shows that the reviewer refuses offers that Owners want, or allows a name that does not fit its action.
- Owners see reason lines that are cut too short to read.
- A slow reviewer makes a Turn with many actions too long.
