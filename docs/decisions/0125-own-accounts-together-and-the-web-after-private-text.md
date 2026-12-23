# 0125: Own accounts can be read one after the other, and private text closes the web

Status: accepted

Date: 2026-12-21

Issue [#1060](https://github.com/kacperborowieckb/billy/issues/1060), part 2 of spec [#1058](https://github.com/kacperborowieckb/billy/issues/1058). The repository owner approved the spec. A rule that the spec does not decide has the mark "chosen in this record". Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [MCP Connections](../areas/mcp-connections.md#the-destination-rule).

It supersedes these rules. All other rules of the named records stay in force.

- [0040](archive/0040-source-connections.md): after outside text, each call that sends data to a destination that is not a source asks the Owner or is denied. A `Read` call to an own account is now an exception. `web-search` as a source no longer lets a search run after a read of an own account.
- [0093](0093-bounded-read-adds-no-source.md): after only bounded reads of a Connection, a read with a text argument asks. It now runs when the run also has text of another named source.
- [0112](0112-composed-reads.md): a Connection that gave a result to a Script read is a source, except after a bounded read. An own account read is now also an exception.
- [0106](0106-file-intake.md), "Nothing leaves without a tap": in a run with `untrusted` File text, a `Read` call to an own account now also runs after a read of another own account. Web Search and writes still ask or are denied.

## Facts that the decision uses

- An **own account** is each connected service (MCP Connection) of the Owner. Web Search and the pages of Page read are not own accounts.
- The Owner asks "what is my day like". Billy reads the calendar. A mail or Notion search is then a call to a second service, so the old rule asked in the chat and denied it in the Brief.
- A search in the Owner's own account shows its words to a service that already holds the data of the Owner. A stranger sees nothing.
- A web query goes to a search provider, and through it to others. It can carry private text.
- By 0040, a run that searched the web before had `web-search` as a source for the rest of the run. So a later query with private text ran with no tap.

## Decision

1. **Own accounts together.** In a run that has text of a named source (a Connection, `web-search`, or a page), a `Read` call to an own account that is not that source runs with no tap, in each approval mode. The gate decision is `RunOwnAccountRead`. Its metric path is `own_account_read`.
2. **The read opens no write.** The output of such a call has `ownAccountRead: true`, and only the gate sets it. It gives no Source Connection, as a bounded read gives none. So a write to that service asks, or becomes a Proposal.
3. **Private text closes the web.** A run that got text of an own account has no open web: `web-search` does not count as a source, also when the run searched before the read. A Web Search asks in an Owner message Turn. A run that Billy starts denies it with the code `other_connection`. A bounded read and an own account read also close the web.
4. **Links.** The Found URL rule of [0111](0111-page-read-and-found-url.md) stays. Text of an own account finds no URL. So a link from it opens only after a tap, and never in a run that Billy starts.
5. **No service has a name in the gate** ([0103](0103-no-tool-exceptions-in-the-gate.md)). The rule holds for each Connection.
6. **The run remembers what it read.** Code reads the own accounts of a run from the tool results, as it reads the sources, also after a reset. A Background Job keeps them in the column `own_accounts_read`, because its next Job Turn has only a notepad. A Trigger Turn over a service starts with that service as read. A Quiet Look about a calendar event starts with the calendar as read ([#1064](https://github.com/kacperborowieckb/billy/issues/1064)), because code reads the event for it. A stored `run_script` result does not name what the Script read. So after a reset, a run with such a result has no open web. Chosen in this record.

### Rules chosen in this record

- **Text with no source opens nothing.** A forwarded message, an `untrusted` Note, and `untrusted` File text name no source. After only such text, a read of an own account with a text argument still asks or is denied. Reason: a stranger wrote the text to Billy, and the run has not yet read a service for the Owner. [0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md) supersedes this for `run_browser_task`.
- **Web text also opens the read of an own account.** The spec says "a run that read outside text".
- **The web closes for the run, not for the Conversation.** The rows of earlier Turns follow the source rule as before. A later Turn sees only a Stub of the private result and the reply of Billy. When each later Turn also had a closed web, every search in the chat would ask until the next Compaction.
- **The Look card follows the rule.** The set-up of a watch or a Stored Script reads with no Look card when the rule lets the read run. The Start card still asks.
- **A definition that is not pinned** (`find_mcp_tools`) is text of the server, not data of the Owner. It makes a source as before and does not close the web.

## Known limits

- A reply can hold private text. A search in a later run can carry that text when a row of that run has `web-search` as a source. This includes the answer Turn after the Owner approves a search, and a run that Billy starts whose Run block quotes such a reply. In these runs the private result itself is only a Stub.
- A Background Job that runs during the deploy starts with no own account in its column. When it read an account and searched the web before the deploy, it can still search.
- After private text, a read of a Found URL still runs. The choice of one URL from a search result can carry a few bits (see 0111).
- A forwarded message or File text can still get such a read in two steps: a bounded read of one own account, then a text read of a second one. The query reaches only a service of the Owner.
- Text of one own account can steer a read of another one. The service gets the query, and the Owner sees no card.

## Rejected options

- **The old rule.** The Brief reads the calendar and cannot search the mail.
- **The read also opens writes.** A mail could then steer a write in another account.
- **An exception for one service.** 0103 refuses it.
- **A mark in the Reviewed Profile for private services.** Each Connection of the Owner is private until a review shows another need.
- **A stored mark on each Conversation row.** Then the web closes for the Conversation, and each search in the chat asks (see "The web closes for the run").

## Revisit if

- A Trace shows a search in a later Turn that carries private text.
- A Reviewed Profile adds a service whose data is public.

## Rollback

Deploy the version before. It ignores the column `own_accounts_read`. It reads a stored output with `ownAccountRead: true` as an ordinary read. So that Connection is then a source in the rows that it stores.
