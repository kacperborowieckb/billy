# 0101: One call class says what a call does

Status: accepted

Partly superseded: [0109](0109-trigger.md): the pause and the stop of a Trigger are `Read`, and its setup, change, and resume are `AlwaysAsk`.

## Decision

This record replaces the Risk Class parts of [0027](archive/0027-actions-and-approval.md) and [0046](archive/0046-annotation-risk-classes.md), and the write classes of [0075](archive/0075-write-classes.md) ([#666](https://github.com/kacperborowieckb/billy/issues/666)).

- Each tool call has one call class: `Read`, `Undoable`, `Lasting`, `AlwaysAsk`, or `Blocked`. A tool declares it and can raise it from its decoded input. In a joined tool, each Operation declares its own ([0177](0177-one-tool-for-each-object-with-operations.md)). The gate reads only this for what a call does.
- When a call waits for the Owner is a separate declaration, the Owner tap: before every run, before an `untrusted` run, or in the run itself. An `AlwaysAsk` call waits before every run unless its tool says otherwise.
- What a call stores or where it sends data stays a declaration of its own: a Standing Instruction, a Routine change, and the outside destinations.
- A Reviewed Profile and the annotations give a tool kind (`read`, `write`, `destructive`, `blocked`). Code turns the kind and the marks into the call class and the Owner tap. The gate never reads the kind.

Records 0087, 0089, 0093, 0094, and 0095 use the earlier names. Their rules stay. Read the Risk Classes `read`, `change`, and `needsApproval` as the call classes and Owner taps of this record, and a write class as the declaration of the tool that it named.

The rules are in [Approvals and trust](../areas/approvals-and-trust.md) and [MCP Connections](../areas/mcp-connections.md).

## Why

What a call did was spread over 4 Risk Classes, 6 write classes, and marks. One class gives the gate one input for it, and later phases (value sources, Grants) have one thing to decide on.

The class alone cannot keep the earlier outcomes. A service write with no inverse is `Lasting`, but some such writes ran in an `owner` Turn and others asked. `connect_mcp_server` and `forget_preview` are `AlwaysAsk`, but their run is the question. This change keeps every outcome of the gate, so it names those cases in the Owner tap and does not hide them in a second class.

## Consequences

- The migration drops the stored Risk Class of open Approvals. Only the Operator metric of the answer used it.
- A Journal Entry from before this change reads with no class.
- The metric path `risk_class` is now `call_class`, and the metric values are the call classes. Points from before keep their old values.

## Considered options

- **Make every `Lasting` call ask.** It removes the Owner tap for services, but a plain write that the Owner asks for would then need a tap. That is a product change for the Grants phase.
- **A sixth class for a `Lasting` call that asks.** It mixes what a call does with when to ask.
- **Keep the old stored values as aliases.** They serve only metrics of open cards.

## Review when

Grants decide which `Lasting` calls ask.
