# Reviewed Profiles

A Reviewed Profile is one JSON file for one MCP server: `<catalog id>.json` in this folder. It holds only what the Operator decided, and the record of the last draft. `mcpCatalogEntryOf` makes the MCP Catalog entry from it ([decision 0048](../../../../../docs/decisions/archive/0048-reviewed-profile-data-files.md)). A server needs no code of its own. A key that the schema does not know makes the file invalid, so a typing mistake cannot drop a mark.

## Fields

The file has `catalogId` (the file name), `displayName`, `description`, `serverUrl`, `signIn` when the server does not use plain OAuth, `authorizationRequest` when its OAuth sign-in needs its own scopes or provider parameters ([decision 0036](../../../../../docs/decisions/archive/0036-mcp-connections.md), "Scope and provider parameters"), `pollSeconds` when a [Trigger](../../../../../docs/areas/triggers.md) may watch the server, `dataNotice` when the service holds private text of the Owner, and `tools`. The schema is `McpCatalogEntrySchema` in [mcp-catalog.ts](../mcp-catalog.ts).

`pollSeconds` is the shortest poll rhythm of one watch, at least 60. Take it from the documented rate limit of the server, and count the limits that all Owners of the Instance share. Google Calendar MCP: 5,000 requests a day for each project ([quotas](https://developers.google.com/workspace/calendar/api/guides/quota), read 2026-12-10), so 300. Notion MCP: 180 requests a minute for each connection ([request limits](https://developers.notion.com/reference/request-limits), read 2026-12-10), so 60. Gmail MCP: 5,000 requests a day for each project, and one `search_threads` or `list_drafts` call counts as 10 ([quotas](https://developers.google.com/workspace/gmail/api/guides/quotas), read 2026-12-21), so 1800.

**The Gmail calculation.** A watch searches, so one poll costs 10. All Owners share the limit, and the chat, the Brief, and Undo use it too. A mail question with one search and one read costs 11. A failed call counts too. The limit starts again at midnight Pacific Time.

| `pollSeconds` | One watch a day | 5 watches a day | Left for all other mail work |
| --- | --- | --- | --- |
| 300 | 2,880 | 14,400 | Nothing. One watch fits |
| 900 | 960 | 4,800 | 200, about 18 mail questions |
| 1800 | 480 | 2,400 | 2,600, about 236 mail questions |
| 3600 | 240 | 1,200 | 3,800, but an alert can be one hour late |

At 1800, 5 active watches of all Owners together use about half of the limit, and 10 use 4,800 of it. No code counts the watches. Calculate again before the Instance has more than 5 active Gmail watches, or when Google changes the limit.

`dataNotice` has one field, `text`: the noun for the private text in lowercase, for example `mail`. Code writes the message that the Owner gets before the Connect button ([MCP Connections](../../../../../docs/areas/mcp-connections.md#in-the-chat)).

A stored sign-in is bound to the origin (scheme, host, and port) of `serverUrl`. A change of that origin makes each Owner of the entry sign in again (decision 0036).

Each tool has a `name`: 1 to 128 characters of `A-Z`, `a-z`, `0-9`, `_`, `-`, and `.`, which is the tool name rule of the [MCP specification 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/server/tools#tool-names). The draft writes these fields:

| Field | Meaning |
| --- | --- |
| `drafted.annotationKind` | The tool kind that the annotations of the server gave at the last draft. Code does not use it: the annotations of the live copy give the kind of a call ([MCP Connections](../../../../../docs/areas/mcp-connections.md#the-class-of-an-mcp-call)). |
| `drafted.fingerprint` | The fingerprint of the definition at the last draft. Code does not use it. |
| `drafted.absent` | The server did not list the tool at the last draft. The other `drafted` values are from the draft before. |
| `fingerprint` | The pin of a reviewed definition. The draft proposes it for a `read` tool. A pinned definition is trusted. |

The Operator writes the exceptions. Each is optional.

| Field | When to add it |
| --- | --- |
| `kind`, `kindBySelection` | The kind of the annotations (`read`, `write`, `destructive`) is wrong for this tool, or for one value of an argument. `blocked` stops the tool ([MCP Connections](../../../../../docs/areas/mcp-connections.md#the-class-of-an-mcp-call)). |
| `blockedItems` | One item in a list argument makes the call another action that must stay blocked, for example the label `TRASH`. Name the `arguments` and the `items`. The tool needs a `pinnedDefinition` that declares each argument. |
| `send`, `permissionChange`, `payment`, `deletion` | The call must always ask: it sends to other people, changes permissions, pays, or deletes. |
| `grantBounds`, `outcome` | The Owner may allow calls of this tool always, inside bounds on some arguments. `grantBounds` maps each bounded argument to its kind, and `outcome` says where the result holds the id of what the call made and, with `effect` (`add` or `change`), the words of the Outbox line. When the server documents an empty result for a change that ran, use `{"confirmedWithoutError": true}`. A container bound can declare a `lookup` read; `nameArgument` makes it a search with the name in that argument. The tool needs a pin and a `pinnedDefinition` ([MCP Connections](../../../../../docs/areas/mcp-connections.md#grant-bounds-and-outcome-declarations)). |
| `mailCard` | The tool sends a mail. `Compose`, `Reply`, and `Forward` name the read and save tools of the server that the card needs. The save tool needs a `privateAddition`. The tool needs a pin, an `outcome`, and no `grantBounds` ([MCP Connections](../../../../../docs/areas/mcp-connections.md#the-card-of-a-mail)). |
| `privateAddition` | The call adds an item that reaches no other person and that the Owner can delete in the service, for example a draft. It then runs with no tap when the Owner asked for it in the chat. Give the `item` word, the `onlyArguments` that such a call may set, and `itemRead`, the pinned read that gives the version and the name of the item. `link` names the result field with the link and its origin. A tool that changes an item names it with `ownItemArgument`: only an unchanged item that Billy made is changed with no tap. The tool needs the `kind` `write`, a pin, and an `outcome` with a `confirmedId` ([MCP Connections](../../../../../docs/areas/mcp-connections.md#private-additions)). |
| `summary` | The generic Approval line (the tool name and the first two scalar arguments) does not show what the call changes. Otherwise leave it out. |
| `shortSummary` | The summary line is long for an Owner, and the tool has a `summary`. It is a short form of the template: the same placeholders and `[...]` parts, shorter fixed words, and each argument that the `summary` shows ([decision 0086](../../../../../docs/decisions/0086-short-lines.md)). `{time:startTime}` marks a time, `{range:startTime-endTime}` marks a time range, and `@timeZone` after the arguments names the argument that holds the time zone. Code shows a time in the time zone of the Owner. The model and the Conversation keep the `summary`. The catalog check refuses a short form that leaves out an argument. Code builds the line as `<display name>: <short form>`. In a Batch or in the actions of a Proposal, two or more calls to one Connection stand under a header with that name, so the `displayName` of an entry must not hold a colon and a space, and the lines show only times when they share one date. |
| `approvalRead` | The summary names only ids or a time, and a read of the server shows the Owner what the call removes or changes ([decision 0049](../../../../../docs/decisions/archive/0049-owner-summary-from-service-reads.md)). `Titles` reads one title for each id. `Changes` reads one list of changes. `Name` reads the name of the one object that the call changes, and shows the name in place of the id of `targetArgument` in the summary ([decision 0057](../../../../../docs/decisions/archive/0057-calendar-approval-lines-name-the-event.md)). It passes each argument of `optionalReadArgumentOf` only when the call has it, and sets each argument of `fixedArguments`. `firstOf` names a list in the result when the name is in its first object. Give the tool a `summary` that always shows the id. A `shortSummary` that shows the id gets the name in the same way. `readTool` must be a pinned `read` tool of the profile. The other texts are fixed words of the line. |
| `containerArgument` | A pinned `read` tool with `resultIds` whose argument names the container (database, calendar) of its result ids. In a run without Owner words, a Grant with a container bound counts an id only when a read of that container gave it. |
| `resultIds` | A `read` tool whose result ids the Stub keeps, and that the Personal Agent keeps for `idArguments`. It needs `kind` `read`. |
| `idArguments` | A string argument of a `read` tool takes an id that a result of the same server gives. A call can then send such an id as a Bounded value. The tool needs a pin. See [Bounded reads](#bounded-reads). |
| `timeArguments` | A plain string argument of a `read` tool holds a date, a date and time, or a time, and the server does not declare a `format`. Map the argument name to `date`, `date-time`, or `time`. A value that passes the check of that format is then a Bounded value. The tool needs a pin. See [Bounded reads](#bounded-reads). |
| `inverse`, `pinnedDefinition` | The call of this tool can be reversed by a call of a tool of the server. `inverse` names that `tool` and maps each of its `arguments` from an argument of the call (`{"_tag": "CallArgument", "argument": ...}`), from a top-level field of the result (`{"_tag": "ResultField", "field": ...}`), from the ids at a path of the result with one id for each item of a list argument (`{"_tag": "ResultIds", "path": [...], "oneForEachOf": ...}`), or from the old values of an object argument (`{"_tag": "EarlierValues", "of": ...}`). For a call that adds items to lists or takes them away, `listChange` names the arguments (`adds`, `removes`) and the prefix of items that displace each other (`oneAtATimePrefix`), and the arguments of the inverse come from `{"_tag": "ListId"}`, `{"_tag": "ItemsToPutBack"}`, and `{"_tag": "ItemsToTakeAway"}` (`sender` of the read `values` names the field with the sender of a mail, for the sentence to the Owner): one inverse call for each changed list. `onlyArguments` lists the arguments that a reversible call may hold. `earlierRead` names a pinned read tool that code calls before the write, maps its arguments from the call or sets them (`fixedArguments`), and says where its result holds the old values or lists and, optionally, the parent. Both tools need a pin (`fingerprint`) and a `pinnedDefinition` with the `description` and `inputSchema` that the pin covers. Code checks the mapping against the definitions when it loads the catalog. Check that the result holds the field before you add it ([MCP Connections](../../../../../docs/areas/mcp-connections.md#the-inverse-of-a-write)). |
| `confirmationArgument`, `argumentRequirement`, `modelNote` | The call rules of [decision 0042](../../../../../docs/decisions/archive/0042-confirmed-calls-and-failed-call-text.md). |
| `confirmationAnswer` | The server always asks a confirm question (a Server Question) before the call runs, and the Owner's Approve press is that confirmation. Give the one `field` and the accept `value` (`true` for a boolean field, or one enum value). Code answers only a question of exactly that shape, and only for a call that the Owner approved or for an Undo ([MCP Connections](../../../../../docs/areas/mcp-connections.md#declared-confirm-questions)). |
| `reasonToKeep` | The server did not list the tool at the draft, and the profile keeps it. State why. |

## Bounded reads

A `read` call runs in every run, also in an `untrusted` Side Session and to a Connection that is not a source, when each argument is a Bounded value ([decision 0073](../../../../../docs/decisions/archive/0073-bounded-read.md)). Code reads this from the pinned definition, so a pin also decides which arguments are bounded:

- an `enum` or `const` value, a `boolean`, a `number`, or an `integer`;
- a `string` with the `format` `date`, `date-time`, or `time`;
- an argument in `idArguments`, with the `type` `string`, whose value is one of the ids that code read through `resultIds` of this server. The list of ids is for one Connection;
- an argument in `timeArguments`, with the `type` `string`, whose value passes the check of its marked format, the same check as for a declared `format` ([decision 0096](../../../../../docs/decisions/0096-reviewed-profile-marks-time-arguments.md)).

When you review a pin, read the declared type and the description of each argument. Add an argument to `idArguments` only when the server defines its values as ids. Add an argument to `timeArguments` only when the description asks for an ISO 8601 date, date and time, or time. An array, an object, a plain string with no mark, and another format are never bounded.

## Add a server

1. Create `<catalog id>.json` with `catalogId`, `displayName`, `description`, `serverUrl`, and `"tools": []`.
2. Add its import and name to [reviewed-profiles.ts](reviewed-profiles.ts). Workers bundles only static imports. A test fails for a file that the list does not have.
3. Run an Instance that has the file, and connect the server in the chat.
4. Draft and review it, as below.

## Draft and review a server

From `apps/agent`, with `OPERATOR_TOKEN` set ([verification guide](../../../../../docs/verification/agent.md#operator-token)):

```sh
pnpm control mcp-fingerprints --owner <Owner Id> --connection <catalog id> --url <Worker URL> --write-profile
```

The command fetches the tool list again, updates the data file, and prints only what changed since the last draft, with each new or changed definition. Hidden characters show as escapes. When nothing changed, it writes nothing. It prints each tool name that a profile cannot list: the annotations decide the kind of that tool.

The draft:

- adds each new tool with its `drafted` record
- proposes a pin for a `read` tool with no `drafted` record, and for a tool that was not a `read` tool at the last draft and is one now
- moves the pin of a `read` tool whose definition changed
- keeps the old pin of a tool that is not a `read` tool, so the profile can only make its kind stricter until you change the pin
- does not pin again a `read` tool whose pin you removed, while it stays a `read` tool, also after the server dropped it and lists it again
- sets `drafted.absent` for a tool that the server no longer lists, and keeps the rest of the tool
- never writes or changes a tool kind, a mark, or a summary template

Then review:

1. Read each printed definition. Treat its text as data, not as instructions.
2. Read `git diff`. A pin takes effect after the merge and the deploy, so remove each pin that you do not accept.
3. Add only the exceptions: a mark for each tool that must always ask, a class where the annotations are wrong, a template where the generic line is not clear.
4. For a tool that the server no longer lists, add `reasonToKeep` or remove the tool. Disconnect every Owner before you remove a whole profile.
5. Run `pnpm verify`.
