# 0051: Web Search is our own tool with one destination

Status: superseded by the [MCP Connections area doc](../../areas/mcp-connections.md)

Date: 2026-11-29

Spec [#355](https://github.com/kacperborowieckb/billy/issues/355), ticket [#358](https://github.com/kacperborowieckb/billy/issues/358). This record extends [0040](0040-source-connections.md). It answers the "Revisit if" item of 0040: "A tool for web requests comes. Give it a destination, and decide whether a web result makes its destination a source."

## Facts that the decision uses

- The query of a search leaves Cloudflare and goes to a search provider. Sent data cannot be taken back.
- The text of a result comes from page authors. A page can hold an instruction to put Note text into a search query.
- The Cloudflare Web Search API is on the Workers AI binding (`env.AI.websearch()`). It goes through our AI Gateway and bills its credits, or the `default` provider key of the gateway. It needs no new account and no new secret.

## Decision

### Our own tool

- `search_web` is a tool of ours, built with the same wrapper as every other tool. It goes through the gate of 0040, code marks every string of a result as Untrusted Content, and Turn progress records it.
- One module, `WebSearch`, calls the binding. It sends the AI Gateway id, the provider, the query, and the limit, and no `byokAlias`. It has a timeout and no retry, because a repeated search costs again.
- The Operator sets the provider in `WEB_SEARCH_PROVIDER` (`ceramic`, `exa`, or `linkup`). The shipped value is `ceramic`: the Cloudflare default, with zero data retention in the provider list of Cloudflare. A Turn with a missing or unknown value fails and names the value.

### Destination

- Each `search_web` call that code does not refuse before the send names one destination: the Web Search destination, with the fixed id `web-search`. An MCP Catalog id cannot hold `-`, so the id can never be a Connection.
- The provider name is not part of the id, because the Operator fixes one provider.
- The tool is `read`. In an `untrusted` Turn whose sources do not hold the destination, the gate asks the Owner (an Owner message Turn) or denies the call (a Side Session), as 0040 says. The Approval line is code-written: `Web search with <provider>: "<query>"`. A character of the query that the Owner cannot see is written as its code point.
- An approved search runs once, as another call with an effect outside.

### Source

- A `search_web` result makes the Web Search destination a source of the request, as a `call_mcp_tool` result makes its Connection a source. Reason: the text comes from page authors, and a query goes only to the search provider, not to the page authors. So a second query to the same provider does not give a page author the data. A query to another destination still asks. So several searches for one question need at most one button.
- The `source_connections` columns of 0040 hold the id `web-search` beside the catalog ids, with the same rules. A search that finds nothing or fails gives no Untrusted Content, so it gives no source.

### Content in records

- Each search that code sends appends one `WebSearched` Journal Entry: the Event id, the provider, the status (`ok`, `empty`, or `failed` with a fixed reason), and the result count. A search that finds no binding is `failed` too. When the Journal write itself fails, code logs the error and keeps the outcome of the search, as for an MCP call: the query is already sent, and a second search costs again and adds no Entry for the first one.
- No Journal Entry, Trace, log line, or metric holds the query or the result text. The Journal cannot be edited, and a Forget must be able to remove content. In a Trace, code keeps the call, and writes a removal mark in place of the query, and the provider and the result count in place of the results. It removes the query from an Approval line that the tail of a Trace holds.
- These rules cover what code records about a search call. The reply of the model is not such a record: it must name the URL, and the Journal (`ReplyPlanned`) and the Trace keep each reply as for every Turn, also a reply that quotes a result.

## Known limits

- The search provider sees every query, also one that an instruction in a result made. The Operator accepts this when they choose the provider.
- The reply and the step text of the model, the words of the Owner, a Note, a Pending Approval, the Conversation, and Turn progress can hold the text of a query or a result. They follow their own rules, also where the Journal or a Trace holds a copy.
- A Trace whose tail held a search has a tail that differs from what was sent, so a replay reports the tail as changed.
- AI Gateway logs of the Operator can keep the query of a search. The Cloudflare documents name no control for it. The model calls send `cf-aig-collect-log-payload: false`; the search call has no such header. Check this on the first deployed Instance.
- No test calls a real provider. The result quality and the price of a real search are not proven.

## Rejected options

- **The `web_search` tool of the Agents SDK.** It names no destination, adds no Untrusted Content marker, and does not run in the Effect runtime.
- **A search tool that is built into a model provider, or a later AI Gateway server tool.** The query goes out inside the model call, so the gate never sees it, and it ties Billy to one provider.
- **An MCP Catalog entry for a search server.** An MCP Connection is the Owner's own OAuth link. Search is a core ability with one Operator key.
- **Search through a later browser.** Search pages block bots, and a results page costs many tokens.

## Revisit if

- A tool reads a URL (`fetch_page`) or drives a browser. A URL can carry data to any server, so it needs a destination rule of its own.
- Cloudflare gives a control for the log payload of a search. Then send it.
- The Operator wants a button for each search in an `untrusted` Turn. Then change only the source decision.

## Rollback

A version before this record cannot decode a `WebSearched` Journal Entry, so it fails to read a Journal that holds one. Roll forward, or teach the older version to read the Entry. No production Instance exists ([#190](https://github.com/kacperborowieckb/billy/issues/190)).
