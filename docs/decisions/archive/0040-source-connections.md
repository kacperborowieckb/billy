# 0040: A call to another Connection asks the Owner

Status: superseded by the [MCP Connections area doc](../../areas/mcp-connections.md)

Partly superseded: [0055](0055-auto-review-of-proposals.md) changes the review rule: the reviewer checks an `untrusted` Proposal, also to a Connection that is not a source.

Partly superseded: [0073](0073-bounded-read.md) lets a `read` call that sends only Bounded values run to a Connection that is not a source.

Partly superseded: [0093](../0093-bounded-read-adds-no-source.md): the result of such a bounded read does not make its Connection a source.

Partly superseded: [0125](../0125-own-accounts-together-and-the-web-after-private-text.md) lets a `Read` call to a second Connection run after text of a named source, and closes the web after a read of a Connection.

Date: 2026-11-28

Issue [#248](https://github.com/kacperborowieckb/billy/issues/248), spec [#255](https://github.com/kacperborowieckb/billy/issues/255). The repository owner decided the source rule on 2026-11-28. This record extends [0027](0027-actions-and-approval.md) and [0036](0036-mcp-connections.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0027](0027-actions-and-approval.md), "The gate": a `read` call runs in every Turn.
- [0036](0036-mcp-connections.md), "Approval": `read` runs. "Side Sessions (#153)": `call_mcp_tool` accepts each call of the class `read`.
- [0039](0039-auto-review.md), "When the reviewer runs": a `change` call of an `untrusted` Turn goes to the reviewer. A `change` call of an MCP tool to a Connection that is not a source does not go to the reviewer.

## Facts that the decision uses

- The arguments of an MCP `read` call go to an external server. A page that Billy reads from one Connection can hold an instruction to put Note text into the query of a `read` call to a second Connection. Before this decision no Approval was asked, also in a Side Session with no Owner present ([lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/), [rule of two](https://ai.meta.com/blog/practical-ai-agent-security/)).
- Sent data cannot be taken back.
- A reviewer model is weakest against text inside the arguments of a call.

## Decision

### Sends data outside

- Each tool says where a call of it sends data outside, from its checked input. `call_mcp_tool` names the Connection of the call. No other tool of today sends text of the model to a service outside, so no other tool names a destination. A later tool for web requests names its destination in the same way.
- A call that code refuses before the server (an unknown Connection or tool, wrong arguments, or a Connection that is not `ready`) sends nothing, so it names no destination. The model gets the refusal with no Approval, as before. A `blocked` call never runs.
- `find_mcp_tools` answers from the local copy. `connect_mcp_server` sends no text of the model. Neither names a destination.

### Source Connections

- A **source Connection** of a request is an MCP Connection that gave Untrusted Content to it: a result of `call_mcp_tool` inside the Untrusted Content marker (also an error text of the server), or a definition of `find_mcp_tools` that is not pinned. Code reads the catalog id from the input of that call. It never reads it from text of the server or of the model.
- The sources of a Turn are the sources of the rows that its request sends or its Run block quotes, and of the tool results of the Turn. They only grow in a Turn.
- **Stored.** Each Conversation row has the column `source_connections`. The reply of a run and a Write-back hold the sources of that run: those of its request and of its tool results. The Summary of a Compaction holds the sources of all rows that it read, the earlier Summary included. All other rows hold none, as their text is not model text written after Untrusted Content.
- **Recorded.** Turn progress keeps the sources of the request next to the Turn Context Block or the Run block. So a Side Session that resumes after a reset has the sources of the block that it sends again, and recovery stores them.

### The gate rule

- In an `untrusted` Turn, a call that sends data to a destination that is not a source asks the Owner with a button. This holds for every Risk Class except `blocked`, also for `read`.
- A Turn that cannot ask the Owner (a Scheduled Task Turn and a Proactive Turn) denies the call with a reason that code writes.
- The rule comes before Auto-review. The reviewer never sees such a call.
- A call to a source Connection runs as before, by its Risk Class.
- An `owner` Turn does not change.
- The Approval summary names the target Connection: its line starts with the Connection name from the MCP Catalog, as 0036 says.

## What follows

- **Content with no Connection.** When the Untrusted Content came only from a forwarded message or an `untrusted` Note, no Connection is a source, so each MCP call asks, and a Side Session denies each one. The repository owner chose the rule with this effect.
- **The first call of a Turn.** A Turn that starts `owner` can call each Connection until a result makes it `untrusted`. Calls of one model step all run, because the model wrote their arguments before it read a result.
- **After a result of A.** A call to B asks. After the Owner approves it, B is a source of the answer Turn and of the later Turns.
- **The main Conversation.** The Conversation does not go back to `owner` (0038), and its rows keep their sources through each Compaction. So a Connection that the chat read once stays a source of the later Owner message Turns, and only a Connection that the chat never read asks.
- **Side Sessions.** The Run block quotes only the last chat messages. A Brief that reads one Connection can no longer read a second one after the first result, unless that one is a source of a quoted message.
- **Rows from before.** The migration gives each earlier row no source. So in an `untrusted` Conversation the next call to each Connection asks, until the Owner approves a call of it or another result of it comes in.

## Known limits

- The rule does not stop data that goes to a source. When a request holds content of A and of B, an instruction in A can send data to B with no button.
- A forwarded message next to a source Connection can steer a call to that Connection with no button.
- A `read` call to the source of an instruction runs, so an instruction in a shared page of A can put Owner data into a query to A.
- The line of a generic summary shows at most two cut argument values. The Owner reads the full arguments with Details.
- A Pending Approval that is listed in a Turn Context Block adds no source. The reply row of the Turn that made it holds the sources.

## Why

Code decides, because a wrong answer sends data out for good. The source rule keeps the normal work: an Owner who asks about one service gets all its reads with no button. A button appears when data can move to a second service, which is the step of the attack.

The sources are on the rows because the Trust Level comes from the rows (0038). A later Turn that is `untrusted` only from the Conversation must know where that text came from, or each call of it asks.

## Rejected options

- **Ask the reviewer.** Reviewer models are weakest against text inside the arguments, and the data cannot be taken back.
- **Ask for each MCP call of an `untrusted` Turn.** After the first MCP result the main Conversation stays `untrusted`, so each read would ask, and an Owner who confirms everything stops reading.
- **A call runs only when its Connection is the only source.** The repository owner chose the source rule. This stricter rule asks for every call after two Connections were read once.
- **The sources only in memory.** A later Turn from the stored rows would know none.
- **The source from the result text.** The server writes it.

## Revisit if

- A tool for web requests comes. Give it a destination, and decide whether a web result makes its destination a source.
- Owner-added servers (#252) come. A server that the Operator did not review makes the limit for a source Connection weigh more.
- The Brief needs two Connections often. Then give Side Sessions a rule of their own.
- An attack uses a second source. Then decide the stricter rule.

## Rollback

A version before this decision does not read the two new columns, and each has a default, so it reads and writes the rows. No production Instance exists ([#190](https://github.com/kacperborowieckb/billy/issues/190)).
