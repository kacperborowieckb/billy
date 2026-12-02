# 0042: The Approve press confirms a call, and a failed call gives its error text

Status: superseded by the [Approvals and trust area doc](../../areas/approvals-and-trust.md)

Partly superseded: [0049](0049-owner-summary-from-service-reads.md) changes "Known limits": code reads the titles of a delete and the changes of a restore, and the line of the Owner shows them.

Date: 2026-11-28

Issue [#280](https://github.com/kacperborowieckb/billy/issues/280). The repository owner decided on 2026-11-28 that the Approve press is the confirmation of a call. This record extends [0027](0027-actions-and-approval.md), [0036](0036-mcp-connections.md), and [0041](0041-allow-rules.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0027](0027-actions-and-approval.md), "Running an approved call": the approved `call_mcp_tool` call sends the exact frozen input. It now also sends the confirmation argument.
- [0027](0027-actions-and-approval.md), "Answer after an approved call", and [0036](0036-mcp-connections.md), "Answer after an approved call (#158, #242)": for a failed call, the model gets only the reason.

## Facts that the decision uses

- In a real chat, an approved Notion page edit and an approved move to Trash failed. The model got only "The service reported an error", so it could not say why or fix the call.
- Notion moves nothing to Trash and restores nothing without the optional argument `user_confirmed: true`. Its definitions tell the client to set it only after the user confirmed, and for a restore only after the user saw what changes.
- The input schema of `notion-update-page` requires only `page_id` and `command`. Its descriptions name the argument that each command needs, so a call that cannot work passed the argument check and reached the Owner.

## Decision

### The confirmation argument

- A tool of the MCP Catalog can name a **confirmation argument**. The Notion entry names `user_confirmed` for the page delete, the database delete, and the version restore.
- Code owns that argument. The run after an Approve press sends it as `true`, when the cached definition of the tool declares it. Every other run removes it, so no call gets it without a tap. A value of the model changes nothing.
- The Approval line does not show the argument. The frozen input, and so the file of Details, holds only what the model sent, which can differ from what the run sends.
- `find_mcp_tools` gives the model a code-written note for such a tool, outside the Untrusted Content markers: leave the argument out, and do not ask for a typed confirmation. The note of the restore also says to read the changes with `notion-get-version-changes` and to list them in the reply that asks for the Approval.

### Arguments that a command needs

- A tool of the MCP Catalog can name, for each value of one argument, one more argument that the call needs. `notion-update-page` names: `replace_content` needs `new_str`, `insert_content` needs `content`, `update_content` needs `content_updates`, `apply_template` needs `template_id`, and `update_verification` needs `verification_status`.
- Code refuses a call that misses it, as it refuses a call that fails the input schema: no Pending Approval, no call, and the model gets the reason.
- The list holds only what the reviewed definition states.
- The Approval line of `notion-update-page` shows the inserted text as its own part, so a stray argument cannot take its place.

### The error text of a failed approved call

- When the service answers an approved call with an error, the reply Turn gets the fixed reason and then the error text, inside the Untrusted Content markers and cut at the result limit. The Turn is `untrusted`.
- The Approval message, its status line, the Pending Approval row, the Journal, and the Conversation keep only what they held before.

## Why

The Owner reads the line of the call and taps Approve. A second question for the same call adds a tap and no safety. Code, not the model, sets the argument, so the meaning "the Owner confirmed this call" stays true. The error text is the only way to learn why a call failed, and a call with no Approval already gives it to the model.

## Known limits

- The line of a delete shows page ids, not page names. The Owner trusts the reply of the model about which page it is.
- Code does not check that the model listed the changes of a restore.
- The list of needed arguments can go out of date. Then code refuses a call that Notion would accept, until a new deploy.
- A server that adds another confirmation argument needs a new Catalog line.
- The real Notion server did not run these paths. The tests use a fake server.

## Revisit if

- A real call fails because the argument is not enough.
- The Owner approved a delete or a restore that changed something else than expected. Then consider page names in the line, or code that reads the changes of a restore.
- Notion changes the arguments of a page update command.

## Rollback

A revert removes the behavior. No stored data and no Journal Entry changes, and a Pending Approval of an earlier version runs as before.
