# 0064: A service call can be an action

Status: superseded by [0083](../0083-proposals-and-choices.md)

Date: 2026-11-30

Issue [#401](https://github.com/kacperborowieckb/billy/issues/401), spec [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0036](../0036-mcp-connections.md), [0042](../0042-confirmed-calls-and-failed-call-text.md), [0050](../0050-server-questions.md), [0057](../0057-calendar-approval-lines-name-the-event.md), [0060](0060-choice-with-several-actions.md), [0061](0061-auto-review-of-choices.md), and [0062](0062-local-changes-as-actions.md).

It supersedes this rule. All other rules of the named records stay in force.

- [0062](0062-local-changes-as-actions.md), "Action tools": `call_mcp_tool` is not an action tool.

## Decision

- **Action tool.** `call_mcp_tool` is an action tool. A call of a connected service is an action when its Risk Class for the input is `change` or `needsApproval`. Code refuses a `read` and a `blocked` call. The schema of an action is the input schema of `call_mcp_tool`.
- **Input of an action.** A tool can check and complete the input of an action before code stores it. `call_mcp_tool` stores the Connection that code chose when the input names none. Code refuses a call that cannot run now, such as an unknown tool, wrong arguments, or a Connection that is not ready, with the reason that a direct call gives. For a Connection that is not ready, code also adds the Reconnect button, as a direct call does.
- **Checks.** The checks of a Pending Approval apply: the Operator secret rule, the size of the line, the Owner Summary of the tool with its rules of [0057](../0057-calendar-approval-lines-name-the-event.md), and the Call Fingerprint, which the action keeps.
- **Buttons.** A service action is never quick. So its Proposal has Details, and a single such Choice also has Reject.
- **Tap.** The action runs as an approved call: with its stored input and Call Fingerprint, and with the confirmation argument of its tool ([0042](../0042-confirmed-calls-and-failed-call-text.md)). A changed live definition fails the action. A Server Question ends the action as `asked`: the Owner gets the question with the reply Turn, and no later action of the Choice runs. An answer to the question runs only the call that asked.

## Why

The Owner expects a button for a change in a calendar or a page, as for a local change. One tool definition for a direct call and for an action keeps the Fingerprint, the confirmation argument, and the Server Question rules equal on both paths.

## Rejected options

- **One action tool for each tool of a service.** The schema of `make_proposal` would hold the tool copies of every Connection, which are text from outside.
- **Store the input and choose the Connection at the tap.** The line that the Owner saw could name another service than the tap uses.
- **Continue the later actions after an answer to a Server Question.** [0060](0060-choice-with-several-actions.md) stops a run at the first action that does not end as done.

## Known limits

- The input schema of `call_mcp_tool` does not describe the arguments of a service tool. The model gets that schema from `find_mcp_tools`, and code checks the arguments when it makes the Proposal.
- An action of a Connection that needs a new sign-in at the tap ends as `unconfirmed`, as an approved call does, also when code sent nothing.
- Code reads the Owner Summaries of a Proposal one action after the other, each with its own time limit, before it sends the message. A service that answers slowly holds a Turn longer for each such action.
- The Conversation entry of an `untrusted` Proposal names `call_mcp_tool`, not the tool of the service.
- No real model run and no real service checked these actions.

## Rollback

No new stored format. A version of 0062 or 0063 can run a stored service action, because it takes the tools of a tap from the same tool set.

## Revisit if

- A real model run shows that the model writes wrong arguments for service actions often.
- The Owner needs to continue a Choice after an answer to a Server Question.
