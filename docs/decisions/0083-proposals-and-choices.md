# 0083: Proposals and Choices

Status: accepted

Date: 2026-12-02

This record supersedes [0052](archive/0052-proposals.md), [0054](archive/0054-write-back-names-proposals.md), [0055](archive/0055-auto-review-of-proposals.md), [0056](archive/0056-outcomes-of-proactive-proposals.md), [0058](archive/0058-choice-proposals.md), [0059](archive/0059-choice-menus.md), [0060](archive/0060-choice-with-several-actions.md), [0061](archive/0061-auto-review-of-choices.md), [0062](archive/0062-local-changes-as-actions.md), [0063](archive/0063-withdraw-a-proposal.md), [0064](archive/0064-service-calls-as-actions.md), [0065](archive/0065-side-sessions-offer-choices.md), [0066](archive/0066-offer-rules-in-each-turn.md), and [0069](archive/0069-short-action-forms.md). It changes no rule of them. It joins them into one record. The current rules are in [the Proposals area doc](../areas/proposals.md). The rules that those records superseded in older records (0015, 0019, 0020, 0027, 0034, 0036, 0039, 0040) stay superseded.

Specs [#288](https://github.com/kacperborowieckb/billy/issues/288) and [#392](https://github.com/kacperborowieckb/billy/issues/392).

## Decision

- **A tap is the one way to run an offer.** Billy offers a change with no Owner request as a Proposal. No Trust Level, Risk Class, or reviewer answer runs it. A text answer never runs it.
- **Two forms, one draft path.** A Side Session sends an MCP write as a Proposal through the normal gate. Each Turn that writes to the Owner can offer one to five named Choices with `make_proposal`. Both use the draft path of every Pending Approval and share `maxProposalsPerRun`.
- **Code says what a tap does.** Each action is a frozen tool call with a code line. The model writes only the name of a Choice. Code refuses a name that looks like a button of code.
- **One tool definition for a direct call and an action.** Code takes the action tools from the tool set, and derives a short input form for each one. The draft and the tap resolve an action in the same way. A new tool needs no second list.
- **Auto-review checks each action of an `untrusted` offer**, with the name of its Choice. A refusal removes only that Choice.
- **A Choice runs its actions in order and stops at the first one that does not end as done.** One run row for each started action makes recovery exact.
- **Billy withdraws its own open offer** when the Owner answers it in words.
- **A tap on a Proactive Message offer records its Outcome.**
- **Each Turn kind gets its own offer rules**, so each instruction is true where the model reads it.

## Why

The product promises that Billy starts the conversation when it can help, and does the work. A scheduled or proactive run could only name a problem. A Proposal offers the fix with one tap. The Owner is not present at the draft, so a write that no person saw must never run. A Proposal arrives unasked and looks like a recommendation of Billy, so a Proposal that outside text planted works like phishing: the reviewer and the code lines stop it before the Owner sees it, and the tap stays the last check.

The action schema copied each tool input schema into `make_proposal`, about 4,700 of 11,900 tool definition tokens of an Owner message Turn. The short forms cut it to about 1,500 tokens with no loss in the real model `proposal-*` runs (refused or invalid calls: 1 of 85 before, 0 of 81 after).

## Rejected options

- **Run a `change` call of an `owner` Side Session at once**, or a setting that lets a Scheduled Task write with no tap. Data would change while the Owner is away, and no Owner asked for it.
- **Review in the gate.** The gate decides before the model step has its results, so a write in the first step that reads outside text would get no review.
- **Draft only after `allow`.** The reviewer answers `ask` for a change that the Owner did not ask for in words, which is the normal case of a Proposal.
- **One review of the whole `make_proposal` call.** One planted action would drop each Choice.
- **A "no" button that code adds**, or a cut name. Billy knows when a "no" helps, and can write a name again.
- **A hand list of action tools**, or one action tool for each service tool. A new tool would get no button, and outside tool text would enter the schema.
- **Run later actions after a failure**, or roll back. Actions of one Choice are related, and a service call cannot be rolled back.
- **Code withdraws on each text message.** Most messages do not answer the offer.
- **Risk Class `change` for a withdrawal.** In an `untrusted` Turn the withdrawal could wait for a tap.
- **Record the Outcome from the result of the call.** The Outcome says what the Owner did.
- **Load the action schema on demand.** It adds a model step to each offer.

## Rollback

The stored formats: the Pending Approval kind `choice_proposal` with the offer value and the selected index, the state `withdrawn`, the table `proposal_action_runs`, and the Journal Entry `ApprovalWithdrawn`. A version before 0058 cannot read a stored Choice Proposal. A version before 0063 cannot read a Journal with `ApprovalWithdrawn`. Prefer a fix forward.

## Revisit if

- A real model run shows that the reviewer refuses offers that Owners want, or allows a name that does not fit its action.
- A real model run shows that the model offers a change that the Owner asked it to make, makes a change that it should offer, or asks for a typed yes.
- Owners get the same offer again while an earlier one waits.
- A run reaches `maxProposalsPerRun`, or a Choice needs more than 10 actions, in normal use.
- The schema of `make_proposal` makes a Side Session reach its token Budget.
- Owners need to continue a stopped run with one tap.
