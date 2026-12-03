# 0046: MCP annotations give the Risk Class, and the allow rule goes away

Status: superseded by the [MCP Connections area doc](../../areas/mcp-connections.md)

Date: 2026-11-28

Issue [#287](https://github.com/kacperborowieckb/billy/issues/287). The repository owner decided on 2026-11-28. This record extends [0027](0027-actions-and-approval.md), [0036](0036-mcp-connections.md), and [0042](0042-confirmed-calls-and-failed-call-text.md). It replaces [0041](0041-allow-rules.md) in full.

It supersedes these rules. All other rules of the named records stay in force.

- [0036](0036-mcp-connections.md), "Approval (#152)" and "Fixed tools": the class comes from the catalog entry, an annotation or an unpinned definition can only raise it, and a tool that the catalog does not list is `needsApproval`.
- [0036](0036-mcp-connections.md), "Pinned tool definitions (#249)" and "Known limit: what a pin covers": every call of a tool with a definition that is not pinned is `needsApproval`.
- [0036](0036-mcp-connections.md), "The Notion entry (#158)" and "The Notion pins": a `destructiveHint` raises a Notion read, and every other Notion tool is `needsApproval`.
- [0039](0039-auto-review.md), "When the reviewer runs" and "Why": the MCP Catalog gives each write to an external service the class `needsApproval`, so each of them keeps the button.

## Facts that the decision uses

- When every write asks, the Owner taps Approve without reading. In a real Notion chat, each page edit asked ([#284](https://github.com/kacperborowieckb/billy/issues/284)). Notion marks `notion-update-page` destructive as a whole, so the allow rule of 0041 never covered a page edit.
- In the reviewed Notion workspace, each tool has the annotations `readOnlyHint` and `destructiveHint`. 18 of 38 write tools are destructive.
- The MCP specification says that annotations are untrusted unless they come from a trusted server. By the specification, a tool that is not read only and has no `destructiveHint` is destructive.
- The Owner chose the server. The server runs the call itself and can change its own data without Billy, so a false hint gives it no new power.

## Decision

### The class of an MCP call

- Annotations give the class of a call, for every Connection. `readOnlyHint: true` gives `read`. A tool that is not read only and has `destructiveHint: false` gives `change`. Every other tool, also one with no hints, gives `needsApproval`.
- A Reviewed Profile (today the MCP Catalog entry) can set the class of a tool, higher or lower than the annotations. It can also set a class for each value of one argument. A value with no class gets the class of the tool, and a tool with no class gets the class of the annotations.
- When a tool has a pin and its definition differs from it, the review does not hold any more: the profile can only raise the class of the annotations. A tool with no pin keeps the class of the profile.
- A definition that is not pinned is still Untrusted Content, so a Turn that reads it is `untrusted`, and Auto-review checks its `change` calls. It does not make a call `needsApproval` by itself.
- A Side Session runs each MCP call of the class `read`, also a tool that no profile lists. The rule of [0040](0040-source-connections.md) does not change.

### Calls that always ask

- A call that sends something to other people (a message, a comment, an invitation, a share), changes permissions, makes a payment, or deletes or trashes is `needsApproval`, whatever the annotations and the class of the profile say. A `blocked` tool stays `blocked`.
- A Reviewed Profile marks such tools with `send`, `permissionChange`, `payment`, or `deletion`. A mark covers every call of the tool, only a call that sets one argument, or only a call whose text matches a pattern, also only under one argument.
- A server that nobody reviewed has no marks. The annotations decide.
- A mark can also cover a call that sets any one of several arguments (`WhenAnySet`, #317). The Google Calendar profile needs it, because `visibility` and `guestPermissions` of an event each change who can see or edit it.

### The Notion profile

- The entry sets no class for a write. It keeps `read` for the 18 reviewed reads.
- `notion-update-page` is `change` for the command `insert_content`. A call that sets `allow_deleting_content` always asks.
- `send`: the comment tools (create, update, reaction), the suggested edit, the calendar event create and update, and the Custom Agent session start and message.
- `send` also covers a page create, a page update, a meeting note create, and a database create that can reach a person: its text mentions a person or a group (`user://`, `<mention-user`, or `space_permission_group`), or a page property holds an id. A mention or an assignment can notify the person. A person property takes a bare id, and code cannot see the type of a property, so a relation or a file property with an id asks too.
- `permissionChange`: the page move, the Skill settings, and a view create or update that sets `configure`, because the view settings can set who may use a form.
- `deletion`: as before. Notion has no payment tool.

### The allow rule

The allow rule of 0041 is removed: the gate step, the rule store, the Behavior Config value `allowRuleMillis`, the table `allow_rules`, and the column `allow_rule_fingerprint`. The Journal still reads `AllowRuleStarted` and `AllowRuleEnded` Entries, and the rule of a call that ran under one.

## Why

Approval must be rare, so that the Owner reads it. The remaining risk of a correct hint is prompt injection, which Auto-review checks for a `change` call in an `untrusted` Turn, and data that goes out, which 0040 covers. Sends, permission changes, payments, and deletes cannot be taken back or reach other people, so they keep the button.

The allow rule only covered a `needsApproval` tool that was not destructive. Under these classes such a tool is `change`, so the rule has no use.

## Known limits

- An `owner` Turn runs a `change` call with no review.
- A server that nobody reviewed can mark a send, a payment, or a delete as not destructive. Then the call runs with no button in an `owner` Turn, and after Auto-review in an `untrusted` Turn.
- A new tool of a reviewed server has no marks until the Operator adds them.
- A pin does not cover the annotations. A server can change a hint of a pinned tool, and the call follows it unless the profile sets a class or a mark.
- The mention mark reads only the text of the arguments. It does not see the content of a template that a page create applies, or of a page that a duplicate copies.
- `notion-create-attachment` with a source URL makes Notion request that URL. It is `change`.
- The reviewer instructions say to ask for a change that names its data only by an id, so an `untrusted` Turn can still ask for a Notion page edit. [#273](https://github.com/kacperborowieckb/billy/issues/273) changes that rule.
- The real reviewer did not run the MCP cases of the fixed set.
- The marks come from one Notion workspace and its definitions of 2026-11-28.

## Rejected options

- **Annotations only for a server with a Reviewed Profile.** The repository owner chose every Connection.
- **Keep the allow rule next to the new classes.** The repository owner chose to remove it.
- **Let a lowering of the profile hold after a changed definition.** The Operator reviewed another definition.
- **Drop the profile class of every unpinned tool.** Most write tools have no pin, so the profile could not lower any of them.

## Revisit if

- A server marks a send, a payment, or a delete as not destructive. Then mark it in a profile, or stop trusting annotations of servers that nobody reviewed.
- Owner-added servers ([#252](https://github.com/kacperborowieckb/billy/issues/252)) come.
- The Operator pins a write tool. Then its profile class follows the pin.
- The number of Approval taps is still a problem after [#273](https://github.com/kacperborowieckb/billy/issues/273).

## Rollback

A revert of the code does not restore the dropped table and column, so a rollback needs a new migration that adds them. A production Instance exists ([#190](https://github.com/kacperborowieckb/billy/issues/190)), so the rollback migration must run on it.
