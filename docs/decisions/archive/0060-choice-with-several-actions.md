# 0060: A Choice runs up to ten actions

Status: superseded by [0083](0083-proposals-and-choices.md)

Partly superseded: [0061](0061-auto-review-of-choices.md) changes "Draft": a refusal of the reviewer removes only the Choice of the action.

Date: 2026-11-30

Issue [#397](https://github.com/kacperborowieckb/billy/issues/397), part of [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0058](0058-choice-proposals.md) and [0059](0059-choice-menus.md).

It supersedes this rule. All other rules of the named records stay in force.

- [0059](0059-choice-menus.md), the rule on actions: "A Choice has at most one action." A Choice has at most 10 ordered actions.

## Decision

- **Draft.** Code checks each action of each Choice as it checks one action. One refused action refuses the whole call, and code stores nothing. The Proposal gets the default expiry, or the shortest expiry of a tool of its actions when that is shorter.
- **Lines.** Code writes one line for each action and never cuts or hides one. All lines of a Proposal together have the limit of one Approval line (3,500 characters), or code refuses the Proposal. This limit leaves room in a Telegram message for the state of each action and the status line.
- **Run.** One tap runs the actions of its Choice in order with no model call, with the stored inputs and Trust Level. The first action that fails, is not confirmed, or gets a Server Question stops the run. After a Restart, the action with a `started` run row becomes `unconfirmed`, and code runs no later action and no action again (0058, "Storage").
- **Two closes of one Open Loop.** A close counts as already done only when it closed in the same Event with the requested reason. So a second action with another reason fails, and its line never says `Done`.
- **Message.** After a run, each line of the selected Choice starts with its state: `Done`, `Failed`, `Not confirmed`, `The service asks`, or `Did not run`. Code reads the state from `proposal_action_runs`. An action with no row did not run.
- **Reply Turn.** It gets each call that ran and its outcome as completed steps. Its input also names, with the code summaries, the actions that did not run.

## Why

One decision of the Owner, such as dropping four old Open Loops, needs one tap. The Owner must see which changes happened, because a run can stop in the middle. The state comes before the line, so text inside a summary cannot pass as a state.

## Rejected options

- **Run the later actions after a failure.** The actions of one Choice are related, and a later one can depend on an earlier one.
- **A run row `not_run` for each action that did not start.** A missing row says the same, and recovery would have more rows to keep right.
- **Roll back the actions that ran.** A call to a service cannot be rolled back.
- **Fake tool results for the actions that did not run.** A step says that a call ran.

## Rollback

No new stored format. A version before this record can run a stored Proposal with several actions, but its message does not show the state of each action, and its reply Turn does not name the actions that did not run. If one Choice holds two closes of one Open Loop with different reasons, that version also counts the second as done and goes on.

## Revisit if

- A Choice needs more than 10 actions in normal use.
- The Owner needs to continue a stopped run with one tap.
