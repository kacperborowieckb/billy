# 0049: Code reads a Notion title or change list for the Owner before an Approval

Status: superseded by the [MCP Connections area doc](../../areas/mcp-connections.md)

Date: 2026-11-28

Issue [#281](https://github.com/kacperborowieckb/billy/issues/281). The repository owner decided on 2026-11-28 that code reads the facts from Notion before the Approval. This record extends [0027](0027-actions-and-approval.md), [0036](0036-mcp-connections.md), [0042](0042-confirmed-calls-and-failed-call-text.md), and [0048](0048-reviewed-profile-data-files.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0036](0036-mcp-connections.md), "Summary templates": an Approval line holds no text from a server. For the tools of this record, the line that the Owner sees holds such text. Every other rule of that bullet stays, and the line that the model gets holds no text from a server.
- [0042](0042-confirmed-calls-and-failed-call-text.md), "Known limits": the first two limits, that the line of a delete shows only ids and that code does not read the changes of a restore.

## Facts that the decision uses

- The Approve press is the confirmation that code sends to Notion (0042). The line of a delete showed page ids, and the list of what a restore undoes came from the model.
- A restore also undoes the edits of other people and removes later comments.
- The reviewed definition of `notion-get-version-changes` states that each changed record has `before`, `after`, and `contributors`, that comments are not listed, and that changes inside the inline databases of a page are not listed. It states no other shape of the reply.
- A page title and the text of a change can come from a stranger, for example in a shared page. It is Untrusted Content.

## Decision

### The Owner Summary

- A Pending Approval keeps its summary, which code writes with no text from a server. Every path to the model uses it: the Turn Context Block, the reply Turn after an Approve, the Conversation, and the Summary.
- A Pending Approval can also keep an **Owner Summary** (the column `owner_summary`): the line with the facts that code read. Only the Approval message shows it, when code sends it and when code edits it. The Details file does not change.
- When the Channel must shorten the line of an answered Approval, it shortens the summary, not the Owner Summary, so a cut never removes the quotes or the mark.
- Approval messages have no link preview, so a link in a title adds no card of another site.

### Which calls, and which reads

- A Reviewed Profile can name an `approvalRead` for a tool: the read tool, the arguments, and the fixed words of the line. The catalog check accepts only a read tool that the profile pins with the class `read`.
- The Notion profile names it for three tools. `notion-delete-pages` and `notion-delete-databases` read the title of each page or database with `notion-fetch`. `notion-restore-version` reads the changes from the restore time to now with `notion-get-version-changes`.
- Code makes the read when it drafts the Pending Approval. The model makes no request and gets no result.
- Code reads only when all of these hold: the live copy of the read tool is a Pinned Tool Definition, the server marks it read only, its class is `read`, its arguments match its input schema, and the gate would let this Turn send data to that Connection with no question ([0040](0040-source-connections.md)). So in an `untrusted` Turn that read nothing from Notion, code sends no id to Notion before the Approval.
- A read changes no Trust Level and adds no Source Connection. It writes the same `McpToolCalled` Journal Entry as another call, with no argument and no result.
- Code reads at most 20 titles for one call, five at a time. All reads of one call share one time limit (`mcpApprovalReadTimeoutMillis`, 15 seconds).

### The line

- Text from the server is in double quotes, on one line, and cut. Code removes control, format, private, unassigned, and other invisible characters, and replaces each quotation mark and backslash with an apostrophe, so the text cannot end its quotes.
- The line names the server after the text: `Notion: move to Trash the page "Shopping list" (title from Notion)`.
- A restore line starts with the summary, then `It undoes (changes from Notion):` and at most 8 changes with up to 2 contributors each, then `and N more`. When long text would make the line longer than one Approval row, code lists fewer changes and counts the others. Text from the server never makes code refuse the call. It ends with fixed words of the profile: the restore undoes every edit after that time, also the edits of other people, and removes later comments, and the line shows no comments and no changes inside inline databases.
- Code takes each entry of a list in which an entry has `before` or `after`. An entry whose text code cannot read is counted and shown as a change that code cannot show.

### A failed read

- The call still asks. The line shows the ids and says that code could not read the title, or shows the summary and says that code could not read the changes.
- This covers a refused read, an error, a time limit, a reply that is not as expected, an empty change list, and an unexpected failure of the code that reads the reply.

## Why

The Owner can only confirm what the Owner sees. Two stored lines keep the rule of 0036 for the model by structure: a new reader of a Pending Approval gets text with no server content unless it asks for the Owner Summary.

An unclear reply shows no list and not a raw dump, because a part of an unknown reply can look complete when it is not.

## Rest risk

A title or a change text can mislead. A stranger who can edit a shared page can name it like another page, or write a text that reads like words of Billy. The quotes and the mark show it as server text, and they cannot make it true. A link, a user name, or a command in such text can be a Telegram link. Letters that are written from right to left can change the order in which the line shows. Letters that look like a quotation mark and are not one stay.

## Known limits

- No real Notion server ran the reads. The tests use a fake server. The reply formats are not proven: the title of `notion-fetch` is the field `title` of a JSON reply, and no example of a reply of `notion-get-version-changes` is documented. When a format differs, the line says that code could not read.
- The line of a restore names the page by the argument of the model. Code reads no title for a restore.
- The line of a restore shows no comments. Code does not read them.
- When Notion cuts the change list itself, the count of the other changes is too low.
- Two pages with the same title look the same in the line. Details has the ids.
- The state of a page can change between the read and the Approve press.
- Pins come from one workspace (0036). A workspace with another definition of a read tool gets no titles and no changes.
- The Owner Summary is server text in the storage of the Personal Agent. A later Forget flow must delete it.
- [#178](https://github.com/kacperborowieckb/billy/issues/178): the line of a page edit still names the page by its id.

## Rejected options

- **One line for the Owner and the model, with the server text marked as Untrusted Content.** It makes each later Turn that lists the Approval `untrusted`, and the owner decision says that the reads change no Trust Level.
- **Read the titles in the model Turn.** The model then gets the text, and the Owner trusts its reply again.
- **Read comments with `notion-get-comments`.** The owner decision names two read tools.
- **Show the raw reply when code does not know its shape.**

## Revisit if

- A real line says that code could not read a title or the changes.
- The Owner approved a restore that removed a comment that mattered.
- Another server needs facts in its Approval line, or needs another shape of read.

## Rollback

A revert removes the behavior. The column `owner_summary` can stay: the earlier code does not read it and shows the summary.
