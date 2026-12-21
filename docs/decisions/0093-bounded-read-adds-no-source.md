# 0093: A bounded read does not make its Connection a Source Connection

Status: accepted

Partly superseded: [0125](0125-own-accounts-together-and-the-web-after-private-text.md): after only bounded reads of a Connection, a read with a text argument runs when the run also has text of another named source.

Date: 2026-12-05

Issue [#478](https://github.com/kacperborowieckb/billy/issues/478), follow-up of [#455](https://github.com/kacperborowieckb/billy/issues/455) and [#468](https://github.com/kacperborowieckb/billy/pull/468). The repository owner decided on 2026-12-01 to merge #468 with the limit that this record removes. The current rules are in the [Approvals and trust](../areas/approvals-and-trust.md) and [MCP Connections](../areas/mcp-connections.md) area docs.

It supersedes these rules. All other rules of the named records stay in force.

- [0073](archive/0073-bounded-read.md), "Decision": "The Connection becomes a source, and the run `untrusted`." The run still becomes `untrusted`. The Connection does not become a source.
- [0073](archive/0073-bounded-read.md), "Decision", "Ids that code read": only an id of an earlier run changes a decision, because an id of the same run already makes its Connection a source. Now an id that a call of the same run read counts at once.
- [0073](archive/0073-bounded-read.md), "Known limits": the first limit (a bounded read opens its Connection for the rest of the run) is removed.
- [0040](archive/0040-source-connections.md), "Source Connections": a `call_mcp_tool` result inside the Untrusted Content marker makes its Connection a source. A result of a bounded read is now the exception.

## Facts that the decision uses

- A **bounded read** is a call that ran only because it sends only Bounded values: the gate decision `RunBoundedRead`, the `bounded_read` path. A `read` with only Bounded values can run for another reason: an `owner` run, or a Connection that is already a source. Such a call is not a bounded read.
- By 0040, a later call to a source follows its Risk Class. So after a bounded read, outside text could tell the model to send a `read` with a text to the same Connection. That call ran with no tap, also in a Side Session.
- A bounded read already runs to a Connection that is not a source. Source status changes the gate only for a call that does not send only Bounded values, and for the Owner Summary of an Approval (`mayReachDestinations`).

## Decision

- The result of a bounded read is Untrusted Content as before, and the run becomes `untrusted`. It adds no Source Connection.
- The gate gives the tool call the fact that it runs as a bounded read. `call_mcp_tool` writes it in its output as `boundedRead: true`, and the declared result sources of `call_mcp_tool` give no Connection for such an output. Code reads the sources from the same output in the run, after a reset, and when it stores the rows. So the reply row, the Write-back, the Summary, and Turn progress hold no source from a bounded read. Later runs that send or quote them do not see one.
- Code reads the sources from the tool outputs. For a stored model message, it reads the `json` or `text` value of the output.
- So after only bounded reads of a Connection, each other call to it follows the destination rule of 0040. It asks the Owner in an Owner message Turn, and a Side Session denies it. A bounded read of it still runs.
- A Connection can be a source for another reason, for example a call that ran by its Risk Class, or an Approval. It stays a source.
- **Ids that code read in the same run.** `rememberResultIds` keeps the ids of a result. The MCP services of the run also add them to their own copy of the read ids. So a read by an id that the run read is bounded at once. Such an id also stays in the stored input of an `untrusted` Turn.

## Why

A bounded read lets a run read a service that it has not read before, because the arguments cannot hold a sentence. That reason does not cover a later call with a text argument. With no source, each such call meets the button or the denial, as before #455.

The fact goes in the output, and not in a list in memory. Code reads the sources again from the messages after a reset and when it stores the rows. The gate decides the fact, and the model and the server cannot write the output field.

A separate stored list of "bounded-only" Connections is not necessary. No rule treats such a Connection differently from a Connection that is not a source.

## Rejected options

- **Keep the source and add a second stored list of bounded-only Connections.** It needs a new column on the Conversation rows and on Turn progress. No rule reads it.
- **Find bounded reads again from the messages.** Code would repeat the gate with the Trust Level and the sources at the time of each call. One step can hold several calls with the same values, so this is easy to get wrong.

## Known limits

- An earlier row that a version before this decision stored keeps the source of a bounded read. A later run that sends that row still treats the Connection as a source.
- The model sees `boundedRead: true` in the output of such a call.
- The tests use a fake server and a scripted model.

## Revisit if

- A rule needs to tell a Connection that only bounded reads reached from one that nothing reached.

## Rollback

A version before this decision ignores the output field `boundedRead`, so it reads the stored rows and Turn progress. A rollback brings back the limit of 0073.
