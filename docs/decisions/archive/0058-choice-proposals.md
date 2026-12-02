# 0058: Billy offers a Choice with make_proposal

Status: superseded by [0083](../0083-proposals-and-choices.md)

Partly superseded: [0065](0065-side-sessions-offer-choices.md) changes "The tool": a Scheduled Task Turn and a Proactive Turn also have `make_proposal`.

Partly superseded: [0069](0069-short-action-forms.md) changes "Schema of an action": the schema holds one short input form for each action tool and not its input schema.

Partly superseded: [0061](0061-auto-review-of-choices.md) changes "Untrusted Turns": Auto-review checks each action of such a Proposal, and code no longer refuses it.

Date: 2026-11-30

Partly superseded: [0059](0059-choice-menus.md) changes "The tool": `make_proposal` accepts one to five Choices. [0062](0062-local-changes-as-actions.md) changes "The tool" and "Quick actions": each local change can be an action, and more calls are undoable.

Issue [#394](https://github.com/kacperborowieckb/billy/issues/394), spec [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0027](../0027-actions-and-approval.md) and [0052](0052-proposals.md). It builds the first path of the spec. Later records of #392 add the other parts.

It supersedes these rules. All other rules of the named records stay in force.

- [0052](0052-proposals.md), "Term": only a Side Session run sends a Proposal. A Proposal is a Pending Approval that Billy offers without an Owner request, also in the main Conversation.
- [0052](0052-proposals.md), "Rejected options", "A separate propose tool": the model has two ways to reach one call. It calls the tool, or it offers the call.
- [0052](0052-proposals.md), "Limit": `maxProposalsPerRun` counts only in a Side Session run. It counts in each message, also in an Owner message Turn.
- [0027](../0027-actions-and-approval.md), "What the Owner sees": each Pending Approval has Approve and Reject buttons. A Proposal that `make_proposal` makes has one button for each Choice.
- [0027](../0027-actions-and-approval.md), "Pending Approval": the states end at `unconfirmed`, and one row holds one frozen call. There is also the state `withdrawn`, and a Proposal holds Choices with ordered actions.

## Decision

- **Terms.** A **Choice** is one button of a Proposal. It has a name and an ordered list of frozen tool calls, its **actions**.
- **The tool.** `make_proposal` is in an Owner message Turn and in the reply Turn after an answer. Now it accepts one Choice with one action, and only `close_open_loop` can be an action.
- **One gate and one draft path.** `make_proposal` has the Risk Class `needsApproval`, so the gate stops it as any call that asks the Owner. Code then drafts the Proposal on the draft path of every Pending Approval. A failed send, a failed model call, and a Restart delete the draft. The Turn cannot end silent while the draft waits.
- **Checks.** Code decodes the action with the input schema of its tool, refuses a `read` or `blocked` call, and applies the checks of a Pending Approval: the check against stored data, the Operator secret rule, the Call Fingerprint, and the size of the line. It cleans a name as it cleans a Server Question label, and refuses a blank name and a name over 32 characters. It never cuts a line. One refusal stores nothing and gives the model the reason.
- **Untrusted Turns.** Until Auto-review checks a Choice ([#400](https://github.com/kacperborowieckb/billy/issues/400)), code refuses `make_proposal` when the Trust Level at the draft is `untrusted`.
- **Quick actions.** Each tool declares which calls the Owner can undo. The default is none. An action is quick when its call is undoable and sends nothing outside. A single Choice with only quick actions shows only its button. The first undoable call is the close of an Open Loop.
- **Button data.** It holds only the Pending Approval id and the index of the Choice.
- **Expiry.** The default expiry, or the shortest expiry of a tool of an action when that is shorter.
- **Answer and run.** A tap answers the whole Proposal. Code runs the actions of the Choice in order with no model call, and stops at the first one that does not end as done. The call id of an action is the Pending Approval id and the action index. A Choice with no action closes the Proposal as a Reject does.
- **Storage.** A Pending Approval of the kind `choice_proposal` holds no call of its own. It holds the offer (its Choices and their actions) as one Schema value, and the index of the selected Choice. The table `proposal_action_runs` holds one row for each action that started, with its state and result. Code writes the row `started` in the transaction that records the answer or the result before it. So a lost run always has one `started` row, which becomes `unconfirmed`, and no action runs again. An action with no row did not run.
- **Schema of an action.** Code derives it from the input schema of each action tool: `actions.items` is an `anyOf` of objects with `tool` (a string `enum` of one name) and `input` (the schema of that tool). The schema uses no `oneOf`, `$ref`, or array size keyword. Code, not the schema, enforces the limits.

## Provider documents

The routes use `@cf/deepseek-ai/deepseek-v4.1-flash-1017` on Workers AI. Read on 2026-11-30:

- The request schema of the model on Workers AI types `tools[].function.parameters` as a JSON Schema object with no keyword limit, and `strict` is `false` by default ([sync-input.json](https://developers.cloudflare.com/workers-ai/models/deepseek-v4.1-flash-1017/sync-input.json)). Billy sends no `strict` value.
- DeepSeek lists `anyOf` and `enum` as supported also in its Beta strict mode, which does not accept `minItems`, `maxItems`, `minLength`, or `maxLength` ([tool calls guide](https://api-docs.deepseek.com/guides/tool_calls)).
- No document states which keywords the Workers AI route accepts outside strict mode, or a size limit for the schema. No real model run checked the schema.

## Why

Billy could only ask the Owner to type "yes". A Proposal offers the fix with one tap, and code, not the model, says what the tap does. The offer is frozen as one value because code never changes it after the draft. The runs are rows because each one changes by itself and must survive a Restart. The storage holds several Choices and actions from the first version, so the later tickets of #392 need no migration.

## Rejected options

- **A table for Choices and a table for actions.** Code reads and writes an offer only as a whole, and a later field of an action needs no migration inside the value.
- **One run result column for the Proposal.** Recovery could not tell which of several actions started.
- **Drafting inside the tool.** The gate and the draft path would then have a second copy.

## Rollback

The migration adds a kind, a state, two columns, and a table, and it changes no stored row. A version before this record cannot read a stored Proposal with Choices: it fails where it reads the open Pending Approvals. A rollback is safe only before the first such Proposal, or after code removes those rows. It can read the rows of the other kinds.

## Revisit if

- A real model run shows that the provider rejects or misreads the action schema.
- A tap needs context that the stored call does not hold.
