# MCP Connections

The current rules for the outside services of an Owner: MCP Connections, the MCP Hub, the MCP Catalog and its Reviewed Profiles, the call class of an MCP call, Source Connections, Owner Summaries from service reads, Server Questions, and Web Search. Terms follow [CONTEXT.md](../../CONTEXT.md). The general gate, Trust Levels, Auto-review, and Bounded values are in [approvals-and-trust.md](approvals-and-trust.md). Proposals are in [proposals.md](proposals.md).

## Terms

- An **MCP Connection** is one Owner's link to one MCP Catalog server. Its state is `authenticating`, `ready`, `failed`, or `needs sign-in`. An Owner has at most one MCP Connection for each catalog entry.
- The **MCP Hub** is the Durable Object for one Owner that owns the MCP Connections and the MCP client.
- The **MCP Catalog** is the Operator's list of supported servers. Code builds each entry from one **Reviewed Profile**.
- The **fingerprint** of a tool definition is `fingerprintTools` of the AI SDK over its description and its input schema, keyed by the tool name.
- A **Pinned Tool Definition** is a tool definition whose fingerprint equals the pin of the tool in the Reviewed Profile. It is trusted. Each other definition is Untrusted Content.
- The **Call Fingerprint** of a tool is the fingerprint of its definition with its annotations `readOnlyHint` and `destructiveHint`.
- A **destination** is where a call sends data outside: the catalog id of a Connection, or `web-search`.
- A **Source Connection** is a destination that gave Untrusted Content to the request of a Turn.
- An **own account** is each Connection of the Owner. Web Search and a page are not own accounts.
- An **Owner Summary** is a second Approval line with facts that code read from a service. Only the Owner sees it.
- A **Server Question** is a kind of Pending Approval that holds the question of an MCP server in the middle of a call.

## The MCP Hub

- The MCP Hub is a Durable Object for each Owner, named by the Owner Id. It is separate from the Personal Agent. It owns the Agents SDK `MCPClientManager`.
- The Personal Agent calls the hub only through RPC and the interface `McpHubPort`. SDK types stay inside `mcp-hub.ts`, `mcp-server-connector.ts`, and `sealed-oauth-provider.ts`.
- **Lazy connect.** The hub uses a subclass of the manager that restores nothing on wake. The hub connects a server only on the first call for it, and waits at most `mcpConnectTimeoutMillis` (30 seconds).
- The Personal Agent calls the hub inside the MCP tools, at the add of a Connection, and for the read of a Trigger: its dry run and its polls on the alarm ([Triggers](triggers.md)). A Telegram message and an Approval press alone never call the hub.
- **One queue for each catalog entry** (`KeyedQueue`). All changes of the hub state of one Connection run in it, one at a time: an OAuth start, a callback, a replay, a connect, a token refresh, a move to `needs sign-in`, an API key connect, the Operator add, and a disconnect.
- **SDK operations.** Each SDK operation belongs to one SDK id `<catalog id>:<epoch>`. A caller reads the epoch once, before its first await, and uses it for each later step, so a call that started before a disconnect never opens a connection after it. A deadline, a failed connect, an SDK timeout, and each close retire the id. A late result of a retired id touches only that id. Each connect retires each tracked id that is not current.
- **Deadlines.** Each MCP request that is not a GET has a deadline of 120 seconds (`mcpRequestDeadlineMillis`), also for a streamed body. A GET stream has no request deadline. Each request to an OAuth endpoint has a deadline of 3 seconds, also for the body read. A call has `mcpCallTimeoutMillis` (30 seconds).
- **Outbound guard.** Each request of the hub goes through a guard. It refuses an address that is not HTTPS, a private, internal, loopback, or link-local address, a name with no dot, and each redirect. The Operator can name one exact origin as an exception for the test server (`MCP_TEST_SERVER_URL`).

## The tool copy

- The Personal Agent keeps the tool list and the state of each Connection in its SQLite tables `mcp_connections` and `mcp_tools`. It writes each tool with its own statement, in one transaction.
- The hub sends the copy after a connect. A Turn reads a snapshot of the copy when it builds its tools. It never waits for the hub to search.
- After `tools/list_changed`, the hub fetches the tools again. It sends the new copy when the fingerprint or the annotations of a tool differ from the last copy that it sent. The RPC `refreshToolCatalog` does the same on request.
- The tool copy sync delivers a copy only when the Connection record is `ready`, checked inside the queue.
- A completion that the Personal Agent already knows does not replace the tool copy.
- A Turn computes the fingerprints from the tool copy when it takes its snapshot, so a new pin needs only a deploy.
- **Drift.** When the Personal Agent stores a copy and a pinned tool has another fingerprint, it writes one `McpToolDefinitionChanged` Journal Entry and one `MCP tool definition changed` warning, in the same transaction. Each pair of pin and fingerprint is recorded once. A tool with no pin is not a drift.

## The MCP Catalog and Reviewed Profiles

- A Reviewed Profile is one JSON file, `apps/agent/src/mcp/profiles/<catalog id>.json`. The `McpCatalogEntry` Schema decodes it and refuses unknown keys. `reviewed-profiles.ts` imports each file. A test fails when the list and the folder differ.
- A catalog id matches `^[a-z][a-z0-9_]{0,31}$`.
- An entry holds the id, the display name, the description, the server URL, the Sign-in Method, the authorization request, the poll rhythm (`pollSeconds`, at least 60; with none, no Trigger watches the server), the data notice, and the tools. The field list is in [the profiles README](../../apps/agent/src/mcp/profiles/README.md).
- For each tool, the Operator writes only the exceptions: `kind`, `kindBySelection`, `blockedItems`, the marks `send`, `permissionChange`, `payment`, and `deletion`, `summary`, `shortSummary`, `approvalRead`, `resultIds`, `idArguments`, `timeArguments`, `confirmationArgument`, `confirmationAnswer`, `argumentRequirement`, `modelNote`, `pinnedDefinition`, `inverse`, and `reasonToKeep`.
- **Result ids.** A `read` tool can declare the shape of the ids in its result: a UUID, a lowercase hex string of a fixed length from 16 to 64, or a safe integer. No shape can hold words.
- **Test entries.** The test-only entries exist only when the Worker variable `MCP_TEST_SERVER_URL` is not empty. The Operator route `POST /operator/mcp-connections` adds a Connection with no sign-in. The add runs in the queue of the entry and never replaces `needs sign-in`. The test setup and `pnpm control request --mcp` use it. `pnpm control mcp-flow` runs the real Edge, Personal Agent, and MCP Hub against a fake Notion server. The deployed Worker does not include the flow Worker.
- **Removal of an entry.** Disconnect every Owner before you remove an entry. The disconnect tool refuses an unknown entry, so its sealed tokens stay and nothing is revoked. If the entry is already gone, put it back, then disconnect.

### The inverse of a write

- A tool can have `inverse: { tool, arguments }`: the tool that reverses its call. Each argument of the inverse comes from:
  - one argument of the call (`CallArgument`);
  - one top-level field of the result (`ResultField`);
  - the ids at a path of the result, one for each item of a list argument of the call (`ResultIds`, for example `pages` then `id` for each created page). The inverse tool argument must be a list of strings with no limit but its length, and a call whose list does not fit that length is not reversible;
  - the old values of the keys of an object argument of the call (`EarlierValues`), which code reads before the write;
  - the lists that the call changes (`ListId`, `ItemsToPutBack`, `ItemsToTakeAway`), which code reads before the write.
- **An inverse of a list change** (`listChange`). A call can add items to lists and take items away, for example the labels of each mail of a conversation. `listChange` names the call arguments that hold the added items (`adds`) and the removed items (`removes`), and optionally `oneAtATimePrefix`, for items that displace each other (the inbox tabs of Gmail). The `earlierRead` gives each list with its id (`values: { objects, id, items }`). Code then stores one inverse call for each list that the change really changed. That call puts back only the items that the list had, and takes away only the items that it did not have. A list that already had the item is not touched. When nothing changed, there is no Undo. A call that adds and removes the same item is not reversible.
- `onlyArguments` lists each argument that a reversible call may hold. A call with any other argument is not reversible, because the inverse does not put that part back. The list must hold each call argument that the mapping and the earlier read use.
- `earlierRead` names a pinned `read` tool of the profile, maps its arguments from the call (`arguments`) or sets them (`fixedArguments`), and says where its result holds the values: the lists of a list change with optionally the field of the `sender`, or a JSON object between `<tag>` and `</tag>` in a text field of the result (`values`), and optionally the parent of the changed object as an attribute in the first element of another tag block (`parent`). The parent block must end before the values block, so the content of the object cannot give a parent. Code reads it each time it chooses the call, before the gate decides, and before an approved run when no read of the Turn is kept. Code forgets the read after the call ran. A call is reversible only when the read gave each key that the call changes. When the read fails or misses a key, the call is `Lasting` and asks. Code keeps the read values only for the Turn, never in a table.
- Only a tool with a pin can have it, and the inverse tool needs a pin too. Each of the two holds its `pinnedDefinition`: the description and the input schema that the pin covers. A test fails when a definition does not have the fingerprint of its pin.
- Code checks the mapping against the two pinned definitions when it loads the catalog. The catalog does not load when the mapping does not fit: an inverse tool that the profile does not list, a `read` or `blocked` inverse tool, an argument that a schema does not declare, a call argument with another type, with a value outside the list of the inverse, or without a limit of the inverse (for example `maxLength`, `pattern`, or `items`), a result field for an argument that is not a string or an integer with no limit, a required argument of the inverse that the mapping does not always give, a list source with no `listChange` or no read of the lists, or a fixed argument that the read does not accept.
- The draft command never writes `inverse` or `pinnedDefinition`. When you move a pin of one of the two tools, copy the new definition from the draft output.

### Grant bounds and Outcome declarations

Accepted in [decision 0113](../decisions/0113-standing-permission-over-typed-effects.md). The Grant bounds, the Outcome declaration, and the bounds of Google Calendar `create_event` are built ([#908](https://github.com/kacperborowieckb/billy/issues/908)), and so is the container argument of a read ([#909](https://github.com/kacperborowieckb/billy/issues/909)). The Notion page writes and the inverse from a read before the write are built ([#912](https://github.com/kacperborowieckb/billy/issues/912)), and so are the Notion container in runs without Owner words, the Notion lookup, and the effect of the Outcome declaration ([#925](https://github.com/kacperborowieckb/billy/issues/925)). The rest of this section is not built yet; the tickets of [#906](https://github.com/kacperborowieckb/billy/issues/906) build it. The Grant rules are in [Approvals and trust](approvals-and-trust.md#grants).

- **Grant bounds** (`grantBounds`). For a tool that can have a Grant, the profile maps each argument that a Grant can bound to its bound kind: `{ "kind": "exactValues", "label": … }` (with an optional `itemField` for a list of objects that each hold only that field, for example `attendees` with `email`), `{ "kind": "numberRange", "label": … }`, `{ "kind": "container", "label": … }` (with optional `idFields` for an object argument that holds the id in exactly one of these fields, and an optional `type` field equal to its name, or `readParent: true` for the parent that the earlier read of the inverse gives for the object of the call), or `{ "kind": "timeWindow", "end": <end argument>, "timeZone": <optional time zone argument> }` on the start argument. The label is the word that the button and the list use (at most 32 characters). A container bound can declare a `lookup` read so that a wider Grant can name the container ([#910](https://github.com/kacperborowieckb/billy/issues/910)): `{ "tool": <read tool>, "arguments": {…}, "items": [<path to the list>], "id": <id field>, "name": <name field>, "parent": <optional parent field>, "nextPage": <optional next page field>, "nameArgument": <optional argument that gets the name> }`. With `nameArgument`, the lookup is a search: code puts the name from the Owner words in that argument. A container with `idFields` or `readParent` stores the looked-up id in the form that the call compares (no dashes, lower case). The catalog does not load when the lookup tool is not a pinned read tool of the same entry. The `McpCatalogEntry` Schema refuses an unknown bound kind. The catalog does not load when a bound names an argument that the pinned definition does not declare, names one argument twice, or sits on a tool with no pin and pinned definition or with no Outcome declaration. `grantTarget` is gone; an `exactValues` bound replaces it.
- **Outcome declaration** (`outcome`). `{ "confirmedId": [<field>, …], "failure": [<field>, …], "effect": "add" | "change" }`: the path in the result object (the structured result, else the text read as JSON) that holds the id of what the call made, and an optional path whose value, when set, means the call failed. A result is `confirmed` only with an id at the path (a string of the result id shape, or an integer). A list on the path is read item by item: each item must give an id, and an empty list is not confirmed. The optional `effect` names the effect in the Outbox line (`Adds in 20 s`, then `Added`; `Changes in 20 s`, then `Changed`); with none, the line says `Sends in` and `Sent`. A tool with no Outcome declaration gets no Grant. A tool whose result holds no id declares `{ "confirmedWithoutError": true }`: each result that is not an error is `confirmed`. Use it only when the server documents an empty result for a change that ran, as Gmail does for four of its label tools.
- **Container argument of a read** (`containerArgument`). A pinned read tool can name the argument that holds the container of its result ids (for example the database of a query). Code keeps the result ids of such a read under that container for the rest of the run, in memory only. In a run without Owner words, an id argument of a call whose Grant has a container bound counts only when it is one of these ids, for the container that the call names ([Approvals and trust](approvals-and-trust.md#grants)). The catalog does not load a container argument on a tool that is not a pinned read tool. Code compares containers and ids with or without dashes, in lower case, also as `collection://<id>`. Notion `notion-search` declares `data_source_url`, so a search inside a database gives the ids of its pages.
- **An inverse from a read before the write** (built). An inverse argument can come from a read that code makes before the write, for the old values of the changed properties (`earlierRead` and `EarlierValues`, [The inverse of a write](#the-inverse-of-a-write)). When the read fails, the call is `Lasting`.
- **A container id** compares with or without dashes, in lower case. A value of the call counts as an id only when the whole value is the id, with or without a scheme such as `collection://`. Any other value, for example a URL or an id after other text, must be equal to the bound, so text around an id cannot reach another container. The parent that a read of the service gives can also be a URL: code takes the id at the end of its path, with no query and no fragment.
- **Proof tools:**
  - Google Calendar `create_event` (built): `calendarId` as a container, `startTime` as a time window with `endTime` and `timeZone`, `summary` as exact values, and `attendees` (by `email`) and `attendeeEmails` as exact values with the label `guests`; the Outcome declaration is the `id` of the result. `calendarId` has the lookup `list_calendars` (`calendars`, `id`, `summary`, `nextPageToken`), and `list_calendars` is a reviewed read. A write with guests matches `send` and stays `Lasting`. `update_event` waits for its pin: the profile has no pinned definition of it yet, so it gets no bounds (not built).
  - Notion `notion-create-pages` and `notion-update-page` (built): the parent as a container, with Outcome declarations. Create gets the inverse `notion-delete-pages` with the id of each created page (the page goes to the trash, and the Owner can restore it there); its parent is the container (`page_id`, `database_id`, `data_source_id`, or `teamspace_id`), and its Outcome declaration is the `id` of each item of `pages`. A create with `allow_async` or with more than 20 pages is `Lasting`. Update gets an inverse that writes back, with `update_properties`, the old value of each changed property that `notion-fetch` read before the write; only a call with `page_id`, `command`, and `properties` (and the tracking arguments) is reversible. Its container is the parent data source or page that the same read gives (`<ancestor-path>`), and its Outcome declaration is the `page_id` of the result. The create parent has the lookup `notion-search` with the name as `query` (`results`, `id`, `title`); a search result gives the id of a database, so a Grant made by name covers a create with `database_id`, and a create with `data_source_id` gets a card. Create declares the effect `add`, update `change`, and Google Calendar `create_event` `add`. A property that holds an id or mentions a person matches `send` and stays `Lasting`.
  - Gmail sends have no Grant bounds: a mail always needs a tap, and one tap is enough ([The card of a mail](#the-card-of-a-mail), [0126](../decisions/0126-a-mail-needs-one-tap.md)). The catalog does not load Grant bounds on a tool with a mail card.

### The draft command

- `pnpm control mcp-fingerprints --owner <Owner Id> --connection <catalog id> --write-profile` drafts the file. It calls the Operator refresh route, which fetches the tool list again and answers with each definition of the stored copy and its fingerprint. It needs no token of the service.
- The command escapes each character that a terminal hides, so hidden instructions are visible in the review.
- For each tool the draft writes the name and a `drafted` record: the tool kind of the annotations and the fingerprint. Run-time code does not read the record.
- The draft writes no `kind`.
- The draft proposes a pin for a new `read` tool and for a tool that became `read`. It moves the pin of a `read` tool whose definition changed. It keeps the old pin of each other tool, which fails closed. It does not pin again a `read` tool whose pin the Operator removed.
- The draft never removes a tool. A tool that the server no longer lists keeps its `drafted` record, marked `absent`. A test requires, for each tool, a `drafted` record that is not `absent`, or a `reasonToKeep`.
- A second draft with no change writes nothing and says so. After a change, it prints only the changes and the changed definitions. Each draft prints the tool names that a profile cannot list: a profile lists only a name that follows the [tool name rule](../../apps/agent/src/mcp/profiles/README.md#fields) of the MCP specification.

### The shipped profiles

- **Notion** (`notion`, `https://mcp.notion.com/mcp`, OAuth, poll rhythm 60 seconds). 18 reads have a pin and the class `read`: `notion-search`, `notion-fetch`, the list, get, query, and version reads. `notion-search` declares UUID result ids. `notion-create-pages`, `notion-update-page`, and `notion-delete-pages` have a pin with their pinned definitions, for the inverses and the Grant bounds above (definitions read from the Owner's live Connection on 2026-12-11).
  - `notion-update-page` is `change` for the commands `insert_content` and `update_properties`. A call that sets `allow_deleting_content` always asks.
  - `send`: the comment tools, the suggested edit, the calendar event create and update, and the Custom Agent session start and message. `send` also covers a page create, a page update, a meeting note create, and a database create when its text mentions a person or a group (`user://`, `<mention-user`, or `space_permission_group`), or a page property holds an id.
  - `permissionChange`: the page move, the Skill settings, and a view create or update that sets `configure`.
  - `deletion`: the page delete, the database delete, the data source update, the folder update, the comment delete, the version restore, and the calendar event cancel.
  - The confirmation argument `user_confirmed` is named for the page delete, the database delete, and the version restore.
- **Google Calendar** (`google_calendar`, `https://calendarmcp.googleapis.com/mcp/v1`, `PreRegisteredClient`, poll rhythm 300 seconds). It asks for the four Calendar scopes and sends `access_type=offline` and `prompt=consent`.
  - Five reads have a pin. `get_event` has the class `read`.
  - `delete_event` has `deletion`. `respond_to_event` has `send`.
  - `create_event` and `delete_event` have a pin. `create_event` names `delete_event` as its inverse: `eventId` is the `id` of the result, and `calendarId` and `notificationLevel` are those of the call.
  - `create_event` has `send` when it has attendees. `update_event` has `send` when it adds or removes attendees.
  - `create_event` and `update_event` have `permissionChange` when they set `visibility` or `guestPermissions` (`WhenAnySet`).
  - A move or an edit of the Owner's own event follows the annotations, also when Google emails the guests about it.
- **Gmail** (`gmail`, `https://gmailmcp.googleapis.com/mcp/v1`, `PreRegisteredClient`, poll rhythm 1800 seconds). It has its own Connection and sign-in next to Google Calendar, and the data notice for `mail`.
  - It asks for `gmail.modify`, the smallest Gmail scope that covers read, search, drafts, send, labels, and trash, and for `openid` and `email`, which give the address for the account label. It asks for no settings scope. It sends `access_type=offline` and `prompt=consent`.
  - The definitions come from the list that the server gives with no sign-in, read on 2026-12-21: 30 tools.
  - A note on `search_threads` tells the model how to watch the mail of one person ([Triggers](triggers.md#a-watch-on-mail)).
  - Seven reads have a pin and the class `read`: `search_threads`, `get_thread`, `get_message`, `list_labels`, `list_filters`, `list_drafts`, and `get_draft`.
  - `send_message`, `reply`, and `forward` have a pin, `send`, an Outcome declaration (the `id` of the result), the confirm answer `ALLOW_ONCE`, and a [mail card](#the-card-of-a-mail).
  - `create_draft` and `update_draft` have a pin, an Outcome declaration (the `id` of the result), and a [private addition](#private-additions). So "save a draft to Ana that says yes" saves a draft with no tap.
  - Five label tools have the class `Undoable`: `label_thread`, `unlabel_thread`, `label_message`, `unlabel_message`, and `update_message_labels`. They archive (take `INBOX` away), label, and mark as read or unread, with no tap. The inverse is `update_message_labels` for each changed mail, from the labels that `get_thread` or `get_message` read before the write (`METADATA_ONLY`, so with no mail text). A call that adds or removes `TRASH` or `SPAM` is `Blocked` (`blockedItems`), so no label change is a way around the tap of the trash.
  - `trash_thread` and `trash_message` have `deletion`, so each call waits for one tap. The card names the conversation or the mail by its subject. The tap also answers the confirm question of Google with "allow once" ([Declared confirm questions](#declared-confirm-questions)). The trash has no Undo in Billy: the Owner can take a mail out of the trash in Gmail.
  - Each other tool is `blocked`: filters, spam actions, sensitive labels, new and changed label settings, and `untrash_thread` and `untrash_message` stay so.

## The class of an MCP call

Code first finds the **tool kind** of the call: `read`, `write`, `destructive`, or `blocked`.

- **Annotations.** `readOnlyHint: true` gives `read`. A tool that is not read only and has `destructiveHint: false` gives `write`. Each other tool, also one with no hints, gives `destructive`. This holds for each Connection.
- **Profile.** A Reviewed Profile can set the kind of a tool stricter or weaker than the annotations (`kind`). It can also set a kind for each value of one argument (`kindBySelection`). A value with no kind takes the kind of the tool. `blockedItems` names list arguments and items: a call with one of these items is `blocked`. A tool with no kind takes the kind of the annotations.
- **A changed pinned definition.** When a tool has a pin and its definition differs, the profile can only make the kind of the annotations stricter. A tool with no pin keeps the kind of the profile.
- **A tool that the profile does not list** takes the kind of the annotations.
- **Always asks.** A call that a mark covers is at least `destructive`, whatever the annotations and the profile say. A `blocked` tool stays `blocked`. A mark covers each call (`Always`), a call that sets one argument (`WhenSet`), a call that sets any one of several arguments (`WhenAnySet`), or a call whose text matches a pattern, also only under one argument (`WhenTextMatches`).

The kind then gives the call class and the Owner tap ([approvals-and-trust.md](approvals-and-trust.md#call-class)). The first line that matches gives the class:

1. `read` is `Read`, and `blocked` is `Blocked`.
2. A `payment` or `permissionChange` mark that matches gives `AlwaysAsk`.
3. A `deletion` or `send` mark that matches gives `Lasting` (a calendar write with guests matches `send`).
4. A `write` tool whose profile names an inverse, with both tools pinned, is `Undoable`.
5. Each other call is `Lasting`.

A `destructive` call has the Owner tap `BeforeEveryRun`, so it asks. A `write` call has none: it follows its call class, so an `Undoable` one runs and a `Lasting` one waits for the Owner, except a [private addition](#private-additions).

- A definition that is not pinned is Untrusted Content, so a Turn that reads it is `untrusted`. It does not make a call `destructive` by itself.
- A call that code refuses before the server is `Read` for the gate, so it never makes a Pending Approval. These are a call that fails the argument check, names an unknown tool, or targets a Connection that is not `ready`.
- The gate then decides by its general rules ([approvals-and-trust.md](approvals-and-trust.md)). A `Blocked` call never runs, and the model gets the reason of the gate.
- The system text does not explain these rules to the model. It says what the model sees: a call runs, waits for a tap of the Owner, or is refused, and its result says which. `test/capabilities.test.ts` reads the text.

## find_mcp_tools

- `find_mcp_tools` is `read`. It answers from the tool copy and makes no request to the service.
- `connection` is optional. With no `connection`, it searches each `ready` Connection, and each match names its catalog id. With no `ready` Connection, it fails with a fixed text.
- `query` is optional. With no query, it lists the tools. A tool whose name is the query comes first.
- It gives the input schemas of the best 5 matches, and an index of up to 40 other matches with 80 characters of each description.
- A pinned definition comes with no marker (`tools`, `index`). Each other definition comes inside the Untrusted Content markers (`unpinnedTools`, `unpinnedIndex`).
- Each Connection whose part of the answer holds Untrusted Content becomes a Source Connection of the Turn. A call that returns only pinned definitions reads nothing.
- For a tool with a confirmation argument, it adds a code-written note outside the markers: leave the argument out, and do not ask for a typed confirmation. A `modelNote` of the profile adds its fixed words to the note. The note of the Notion restore says to read the changes with `notion-get-version-changes` first and to list them in the reply that asks for the Approval.

## call_mcp_tool

### Before the call

- `connection` is optional. With none, code chooses the one `ready` Connection whose tool copy has a tool with that exact name. Code chooses it when the AI SDK reads the tool call, before the gate. Each reader of the input sees the chosen catalog id: the call class, the gate, Auto-review, the frozen input, the Call Fingerprint, the Source Connections, the Stub, the Write-back, and the Trace skeleton.
- When no `ready` Connection has the tool, or more than one has it, code refuses the call with a fixed text. The Trace codes are `no_connection_has_tool` and `many_connections_have_tool`.
- Code checks the arguments against the cached input schema (`@cfworker/json-schema`) before the gate.
- Code refuses an argument name that the input schema does not declare in `properties`, with no request. The check applies when the root of the schema has `properties`, sets `additionalProperties` to `false` or leaves it out, and has no `patternProperties`, `allOf`, `anyOf`, `oneOf`, `$ref`, `if`, `dependentSchemas`, `dependencies`, or `unevaluatedProperties`. The refusal names the declared arguments only for a pinned definition. For another definition, it sends the model to `find_mcp_tools`.
- **Arguments that a command needs.** A profile can name, for each value of one argument, one more argument that the call needs (`argumentRequirement`). Code refuses a call that misses it, as it refuses a call that fails the input schema. `notion-update-page` names one for each of its commands.
- A Connection that is not `ready` gives a tool result that says that the task is not done and that code adds a Reconnect button. Code stores a connect request for the Turn.

### The call

- **Confirmation Argument.** Code owns it. The run after an Approve press sends it as `true` when the cached definition declares it. Each other run removes it. A value of the model changes nothing. The Approval line does not show it, and the frozen input holds only what the model sent.
- **Check at the time of a call.** The call request carries the expected Call Fingerprint from the tool copy of the Turn. A Pending Approval stores it in `expected_fingerprint`, and an approved call sends the stored value.
- Before each call, the hub reads the tool list from the server again, with no cache, within `mcpConnectTimeoutMillis`. It makes the call only when the list has the tool and each tool of that name gives the expected value.
- Otherwise it makes no call. The model gets a code-written reason, an approved call ends as failed, and `McpToolCalled` has the status `failed`. The hub sends the live tool copy to the Personal Agent, so the next Turn computes the class from the new tool. Another try of the model in the same Turn sends the value of the same copy, so the hub refuses it again. A tool list that fails or passes its deadline also makes no call. A refused Approval is used up. A Pending Approval with no stored value runs nothing.
- **A read that stays the same read.** When the live tool differs, the `Failed` outcome of the hub carries the live tool copy. The Personal Agent then makes one second call with the Call Fingerprint of the live copy, in the same Turn, when no tap approved the call, the call answers no Server Question, and all of these are true:
  - The tool kind that the gate used is `read`, and the tool kind from the live copy and the pin state of the live definition is `read` too. So the call class stays `Read`.
  - The live copy has the same `readOnlyHint` and `destructiveHint`.
  - The arguments of the call pass the checks of the live input schema (`callRefusalOf`).
  - When the gate ran the call as a bounded read, the arguments are still bounded under the live copy. A pinned tool whose definition changed loses its pin, so its arguments are no longer bounded, and the call stops.
  - The live definition can have new or removed properties and other values. The next Turn would compute the same class from the same copy and run the call with no tap, so the same gate decides. A pin stays only a review mark: the Operator moves it with a new draft (#901).
- **A change of wording only.** For each other call, the Personal Agent makes the second call only when all of these are true:
  - No tap approved the call, and the call answers no Server Question. A Pending Approval stores only the fingerprint, so code cannot compare the meaning of an approved call.
  - The live copy has the same name, `readOnlyHint`, and `destructiveHint`.
  - Its input schema is the same when code leaves out the wording keywords `description`, `title`, `examples`, and `$comment`. A property with such a name, and the values of `enum`, `const`, and `default`, still count (`mcp-tool-meaning.ts`).
  - The tool kind of the call, computed from the live copy and the pin state of the live definition, equals the kind that the gate used. So a pinned tool whose wording changed loses its pin, its kind can become stricter, and then the call stops.
- For a call that is not such a read, each other difference that the Call Fingerprint covers stops the call: a new or removed property, another type, another list of values, another required property, another annotation, or a tool that the server no longer lists. A change of the top-level `title` of the tool only does not change the fingerprint, so the call runs. A `title` inside the input schema is part of the fingerprint, so its change goes through the wording check above. The retry is the only one. When the live list differs again, the call stops with the same notice. A Server Question of the retried call stores the fingerprint of the live copy.
- A JSON-RPC error that the server sends for `tools/call` is a failed result. Its message comes inside the Untrusted Content markers. A transport failure, a timeout, and a sign-in error keep their own outcomes.
- **Exactly once.** `call_mcp_tool`, `search_web`, and `connections` op `disconnect` declare an external effect, so they follow the exactly-once rule of [Approvals and trust](approvals-and-trust.md).

### The result

- The result comes inside the Untrusted Content markers, so the Turn becomes `untrusted`. Code cuts it at `mcpResultMaxCharacters` (8,000) with a visible notice.
- A call that times out or fails returns a status and a notice to the model.
- Each call writes one `McpToolCalled` Journal Entry with the Connection, the tool, the call class, and the status. It holds no argument and no result. A Trigger poll writes one only when it fires or fails.
- The stored Conversation keeps a Stub of the call ([conversation-and-turns.md](conversation-and-turns.md)). The Stub keeps at most 50 ordered result ids that match the declared shape.
- **After an Approve.** An approved call that settles gets one reply Turn. The reply Turn gets the `call_mcp_tool` output as a completed step, so it is `untrusted`. A failed call gives the reason "The service reported an error" and then the error text of the service, inside the markers and cut at the result limit. A call that was never sent because the Connection was not ready at the run (for example it needs a new sign-in) gives the reason "The call was not sent" and the notice, so a retry is safe. A timeout gives the unconfirmed text, never "done".

### The undo of a service write

The general rules of an undo are in [receipts-and-undo.md](receipts-and-undo.md#undo).

- After a `call_mcp_tool` call that is not an error, code stores the inverse call when the tool has an `inverse`, the definitions of both tools equal their pins, and the result holds each id that the mapping names. An id is a safe integer, or 1 to 256 letters, digits, `_`, `@`, `.`, `:`, or `-`. Code reads it from the structured result, else from the text as JSON: a `ResultField` only from the top level, and `ResultIds` only at its declared path, so a text of another field never gives an id. A call whose inverse needs earlier values stores it only when code read them before the write.
- A call with no stored inverse cannot be undone. This also holds when the result was not confirmed.
- An approved call stores its inverse too.
- An inverse of a list change can be several calls of one tool, one for each changed list. The item is undone only when each call is confirmed. When some calls fail, the item stays and the undo is not confirmed. When each call fails with an error of the service, the undo is refused, as for one call. A repeat sends all calls again. This is safe, because each call sets items and does not count.
- The undo sends the inverse call with the rules of an approved call: code sets the Confirmation Argument to `true`. The marks and the class of the inverse tool do not apply, so an inverse with `deletion`, as `delete_event`, makes no Pending Approval of its own and no Owner Summary. The gate decides the `changes` op `undo` call as for each undo ([receipts-and-undo.md](receipts-and-undo.md#an-undo-in-an-untrusted-turn)): the request to undo is the Owner's answer.
- Code sends it only when the Connection is `ready` and the inverse tool still equals its pin, with its Call Fingerprint.
- The model gets only code text. It never gets the result or the error text of the inverse call, so the undo adds no Untrusted Content and no Source Connection.
- The call names no destination for the gate: it sends only values of the first call, ids of its result, and old values that code read from the same Connection back to that Connection. The model never gets the old values.
- When the inverse tool declares a `confirmationAnswer`, code answers that confirm question once ([Declared confirm questions](#declared-confirm-questions)).
- An error of the service, a Server Question that code does not answer, a changed tool, and a Connection that is not `ready` change nothing for that call, and the item stays. Other calls of the same undo can have run ([an inverse of a list change](#the-inverse-of-a-write)): then the undo is not confirmed. A Connection that needs a new sign-in also gets the Reconnect button. A timeout or a transport failure is not confirmed, and the item stays.
- Each sent inverse call writes one `McpToolCalled` Journal Entry.

## Source Connections

- Each tool declares where a call sends data outside, from its checked input. `call_mcp_tool` names the Connection of the call. `search_web` names `web-search`. `read_page` names `page:<host>`. No other tool names a destination. `run_browser_task` can visit more than one host, so it declares the URLs that it starts from, and the gate decides on them ([Browser](browser.md#the-browser-task)).
- A call that code refuses before the server sends nothing, so it names no destination. `find_mcp_tools` and `connections` op `connect` name no destination.
- A destination becomes a source of a request when it gave Untrusted Content to it: a `call_mcp_tool` result inside the marker (also an error text of the server), a `find_mcp_tools` definition that is not pinned, a `search_web` result, a `read_page` result with page text (the host of its final URL), or a `run_browser_task` result with a page (also the host of its final URL), except after [a block with no text of a site](browser.md#a-block-with-no-text-of-a-site). Code reads the id from the checked input of the call, never from text of the server or of the model; for a page, from the final URL that Browser Run gave.
- A result of a bounded read makes no source ([approvals-and-trust.md](approvals-and-trust.md), [0093](../decisions/0093-bounded-read-adds-no-source.md)). A result of an own account read makes none either (see [Own accounts together](#own-accounts-together)).
- The sources of a Turn are the sources of the rows that its request sends or its Run block quotes, and of the tool results of the Turn. They only grow in a Turn.
- **Stored.** Each Conversation row has the column `source_connections`. The reply of a run and a Write-back hold the sources of that run. The Summary of a Compaction holds the sources of each row that it read. Each other row holds none.
- Turn progress keeps the sources of the request, so a Side Session that resumes after a reset keeps them.
- Content from a forwarded message or an `untrusted` Note has no source. A search that finds nothing or fails gives no source.

### The destination rule

- In an `untrusted` Turn, a call that sends data to a destination that is not a source asks the Owner with a button. This holds for each call class except `Blocked`, also for `Read`. A `Read` call to an own account can be an exception ([Own accounts together](#own-accounts-together)). In a run with Owner words, a [private addition](#private-additions) goes to its Auto-review job in place of the button.
- A Side Session denies such a `read` call with a reason that code writes (denial code `other_connection`). A write in a Side Session becomes a Proposal or is denied before this rule applies ([proposals.md](proposals.md)), except an `Undoable` write of a Trigger Turn or a Scheduled Task Turn: when this rule stops it, it becomes a Proposal.
- The rule comes after the Grant check and before the Lasting card job of Auto-review. The card job never sees such a call. The Grant text job can see it first, when a live Grant can cover it ([approvals-and-trust.md](approvals-and-trust.md#grants)).
- A call to a source runs by its call class and its Owner tap. There are two exceptions. `read_page` runs with no tap after outside text only for a Found URL ([Page read](#page-read)). `web-search` is not an open source after a read of an own account ([The web after private text](#the-web-after-private-text)).
- A `read` call that sends only Bounded values runs in each of these cases ([approvals-and-trust.md](approvals-and-trust.md)). Its result does not make the destination a source, so a later write to it still follows this rule.
- An `owner` Turn can call each Connection by the call class and the Owner tap of each call until a result makes it `untrusted`. Calls of one model step all run with the Trust Level from before the step.
- After the Owner approves a call to a destination, that destination is a source of the reply Turn and of the later Turns that send its rows.

### Own accounts together

[Decision 0125](../decisions/0125-own-accounts-together-and-the-web-after-private-text.md).

- In a run that has text of a named source, a `Read` call to another own account runs with no tap, in each approval mode. The named source is a Connection, `web-search`, or a page. The gate decision is `RunOwnAccountRead`, and the metric path is `own_account_read`.
- The named source must be another one than the destination. It is a Source Connection of the run, or an own account that the run read.
- Text with no source (a forwarded message, an `untrusted` Note, `untrusted` File text) does not open such a read by itself. After a read of an own account in the same run, also a bounded one, a read of another own account runs.
- A Quiet Look whose news holds a calendar event starts with the calendar as an own account that the run read, because code read the event for it. So its free text search of the mail runs. Its web stays closed.
- The output of such a call has `ownAccountRead: true`, and only the gate sets it. The call makes no Source Connection. So each write to that Connection asks or becomes a Proposal, except a [private addition](#private-additions) that the Owner asked for.
- The run becomes `untrusted`, as after each MCP result.
- The read for an Owner Summary and the first read of a watch or a Stored Script follow the same rule.
- **Runs that read an own account.** The reply Turn, the Brief and each other Proactive Turn, a Scheduled Task, a Trigger Turn, a Quiet Look, and a Background Job, also one of a goal, have the read tools of the Connections. The check before a Reminder has none.

### The web after private text

- A run that got a `call_mcp_tool` result with Untrusted Content has a closed web: a Web Search asks in an Owner message Turn and in a Job Turn of a job that the Owner asked for, and a run that Billy starts denies it (`other_connection`). This holds also when the run searched before the read, and also after a bounded read.
- A Background Job can then look on the web through a [Part](background-jobs.md#parts), which gets one checked text and nothing else of the job. The web of the job itself stays closed.
- A URL from the text of an own account is not a Found URL. So a `read_page` call of it asks, and a run that Billy starts denies it.
- The own accounts of a run come from its tool results, also after a reset, and from what code read for the run before it started ([Own accounts together](#own-accounts-together)). A Background Job keeps them for its later Job Turns ([background-jobs.md](background-jobs.md)). A Trigger Turn over a service starts with that service as read. After a reset, a run with an `untrusted` `run_script` result has a closed web, because the result does not name what the Script read.
- The rows of earlier Turns do not close the web. They follow the source rule.

## Side Sessions

- A Scheduled Task Turn, a Proactive Turn, and a Trigger Turn have `find_mcp_tools`, `call_mcp_tool`, `search_web`, and `read_page`.
- A `read` call runs by the destination rule, also for a tool that no profile lists.
- In a Trigger Turn and a Scheduled Task Turn, an `Undoable` call runs with no tap up to the change limit when the source rule lets it ([approvals-and-trust.md](approvals-and-trust.md#runs-without-owner-words)). Each other call that is not `read`, and each write of a Proactive Turn, never runs without a tap. It becomes a Proposal or is denied ([proposals.md](proposals.md)).
- A Connection that is not `ready` returns its state to the model as a tool failure. The Turn continues and sends its message.
- At the start, the run stores a connect request for each Connection in `needs sign-in`, so its message has the Reconnect button also when the model reads nothing.
- The Write-back of a run that read a Connection names the Connection in its `read:` line, with the display name from the catalog.
- A Side Session makes no Server Question. The model gets a fixed reason, and the Write-back says `not done, needs the Owner's answer: <service> <tool>`.

## Approval lines

### The code summary

- Code writes the summary of a Pending Approval with no text from a server. Each path to the model uses it: the Turn Context Block, the reply Turn, the Conversation, and the Summary.
- The line starts with the display name of the Connection.
- A tool can have a `summary` template with `{field}` placeholders for scalar arguments. Dotted paths are allowed. A placeholder can name other paths after `|`, and code takes the first path that holds a scalar.
- A path that crosses a list reads each item. It shows the first value and adds "and N more". For a flag, it shows `true` when any item sets it. Outside `[...]` the count is each list item. Inside `[...]` it is only the items that have a value.
- Code drops a part in `[...]` only when no item has a value for its placeholders. A value that is present and cannot be read shows `...`.
- Code fills the template from the frozen arguments. It quotes strings, keeps them on one line, and cuts each value at 60 characters.
- A tool with no template gets the generic line: `<Connection name>: <tool title>` and at most two scalar argument values. The title comes from the tool name with only letters and digits, never from server text.
- A template is optional. Add one only where the generic line is not clear. A template names each option of a call that deletes or replaces something.
- The Approval line of `notion-update-page` shows the inserted text as its own part.

### The Short line

- A tool can have a `shortSummary` ([decision 0086](../decisions/0086-short-lines.md)): a short form of its `summary` template, with the same placeholders and `[...]` parts. Code builds the **Short line** from it and the frozen arguments. It starts with the display name of the Connection. A tool with no short form has no Short line.
- Only the fixed words are shorter. Each argument that the `summary` template shows stays in the short form. The catalog check refuses a short form that leaves out an argument path of the template, a short form with no template, and a time mark in a template. A short form can show more, for example the time zone of a time.
- `{time:startTime}` marks an argument as a time. `{range:startTime-endTime}` marks two arguments as a time range. `@timeZone` after the arguments names the argument that holds the time zone. Code shows a time as a weekday, a day, a month, and a 24-hour time, for example `Thu 3 Dec 08:00-10:00`, with the day once in a range inside one day and no year.
- A time with an offset is shown in the time zone of the Owner. A time with no offset and no named zone is shown as the input has it. A time zone that the call names and that is not the zone of the Owner is shown after the time, and the time stays in that zone. A zone that code does not know is shown in quotes. When the Owner has no known time zone, a time with an offset is shown with its offset. A text that is not a time is shown in quotes.
- Code stores the Short line in the column `short_line` and in each action of a Proposal. It holds no text from a server.
- The Approval message of the gate, the action lines of a Proposal, and their state after a run show the Short line, or the Owner Summary when the call has one. The model, the Turn Context Block, the Conversation, the Summary, the Write-back, the Journal, the Details file, and the header of a Server Question keep the summary.
- **One header for each Connection.** In a Batch and in the action lines of a Proposal, two or more calls to one Connection stand together under one header, which has the display name of the Connection and, when every line with a time under it has the same local date, the date once (`Google Calendar · Thu 3 Dec`). The lines under a header start with their number and show only the times in that case, and a name line does not repeat its mark `(name from <Connection>)` or `(name and time from <Connection>)`. A title line keeps its mark, for example `(title from Notion)`. A call to a Connection that stands alone, and a call of a local tool, keep their lines with no header. Code reads the name from the start of the line and the dates only from the text that code wrote, never from a text in quotes. The catalog check refuses a display name with a colon and a space ([decision 0086](../decisions/0086-short-lines.md)).
- The shipped Google Calendar profile gives `create_event`, `update_event`, `delete_event`, and `respond_to_event` a short form, for example `Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00`.

### The Owner Summary

- A profile can name an `approvalRead` for a tool. Code then reads facts from the service when it drafts the Pending Approval, and stores them in the column `owner_summary`.
- Only the Approval message shows the Owner Summary, when code sends it and when code edits it. The model never gets it. The Details file does not change.
- When the Channel must shorten the line of an answered Approval, it shortens the Short line when the call has one, else the summary, never the Owner Summary.
- For a tool with a `shortSummary`, code builds the Owner Summary from the short form, with the name in place of the id.
- Approval messages have no link preview.
- The catalog check accepts only a `readTool` that the profile pins with the class `read`.
- There are three shapes:
  - `Titles`: one title for each id. `notion-delete-pages` and `notion-delete-databases` read titles with `notion-fetch`. Code reads at most 20 titles for one call, five at a time.
  - `Changes`: one list of changes. `notion-restore-version` reads the changes from the restore time to now with `notion-get-version-changes`.
  - `Name`: the name of the one object that the call changes. `update_event`, `delete_event`, and `respond_to_event` read `get_event` with the `eventId` of the call, and with its `calendarId` only when the call has one. `notion-update-page` reads the page title with `notion-fetch` and the `page_id` of the call (#504).
- **When code reads.** Code reads only when each of these holds: the live read tool is a Pinned Tool Definition, the server marks it read only, its class is `read`, its arguments match its input schema, and the gate would let this Turn send data to that Connection with no question.
- A read changes no Trust Level and adds no Source Connection. The model makes no request and gets no result. The read writes a `McpToolCalled` Journal Entry with no argument and no result.
- All reads of one call share one time limit, `mcpApprovalReadTimeoutMillis` (15 seconds).
- **Server text in the line.** It is in double quotes, on one line, and cut at 60 characters. Code removes control, format, private, unassigned, and other invisible characters. It replaces each quotation mark and backslash with an apostrophe. The line names the server after the text, for example `(title from Notion)`.
- **A restore line** has the summary, then `It undoes (changes from Notion):` and at most 8 changes with up to 2 contributors each, then `and N more`. When long text makes the line too long for one Approval row, code lists fewer changes and counts the others. It ends with fixed words of the profile: the restore undoes each later edit, also edits of other people, removes later comments, and the line shows no comments and no changes inside inline databases. An entry that code cannot read is counted and shown as a change that code cannot show.
- **A name line** keeps the whole code summary, or the whole Short line when the tool has a short form. It shows the target as the quoted name, and the start time when the profile names a `whenField` and code reads a time from it, in place of the id. With a start time, it ends with `(name and time from <Connection>)`, for example `(name and time from Google Calendar)`. With no start time, it ends with `(name from <Connection>)`, for example `(name from Notion)`. `<Connection>` is the display name of the Connection. A Notion page edit has no `whenField`. The time is the wall clock of the event's start with its UTC offset, for example `Thu 3 Dec 10:00 +01:00`. Code cuts the name so that name and time fit the 60-character value limit. With no start time, code cuts the name at 40 characters. A quoted text in the middle of the line loses its end punctuation and spaces. The stored summary and the Details file keep the id of the target, for example the event id or the page id.
- `delete_event` and `respond_to_event` have templates, so their code summary holds the event id. A name line replaces the id with the name and time. A failed read keeps the id. The line of a response also shows its comment.
- **A failed read** still asks. The line shows the ids and says that code could not read the title, or says that code could not read the changes, or ends with `(code could not read the event name)` or `(code could not read the page name)`. This covers a refused read, an error, a time limit, an unexpected reply, an empty change list, and an unexpected failure.
- A Proposal and an Approval of a direct call use the same draft, so both get the Owner Summary.

## The card of a mail

Accepted in [decision 0126](../decisions/0126-a-mail-needs-one-tap.md) and built ([#1061](https://github.com/kacperborowieckb/billy/issues/1061)). A Reviewed Profile gives a tool that sends mail a `mailCard`. A call of that tool then sends nothing. Code makes a [card that code writes](proposals.md#a-card-that-code-writes) with the choices **Send**, **Save as draft**, and **No**.

- **What it shows.** To, Cc, and Bcc with exact addresses, the subject, and the full text. The recipients come from the call or from a read of the mail service, never from words of the model.
- **What the tap sends.** The frozen call holds each shown field, so the sent mail equals the card. One field differs: Gmail writes the subject of a forward itself, and the card says so.
- **A new mail** (`Compose`). The card shows the arguments of the call.
- **A draft of the Owner** (`Compose` with `draftId`). Code reads the draft and shows it. It stores a fingerprint of the content. Right before the send, code reads the draft again. When the content differs or cannot be read, nothing is sent. The card has no Save as draft. Gmail on the web saves a draft again as HTML when the Owner opens it. HTML that holds only lines of the same plain text is plain text for the card. When Gmail refuses the exact (RAW) read, code cannot see an attachment or another part: the card says so, the `messageId` is the version that code compares before the send, and a draft with no text gets no card.
- **A reply** (`Reply`). Code reads the original mail. A reply goes to its sender. A reply to all goes also to its other recipients, without the Owner's own address, which code takes from a sent mail. When code cannot find that address, it stays on the card. A reply to a mail that the Owner sent goes to the recipients of that mail. The frozen call is the send tool with the exact recipients, the subject with `Re:`, and the id of the original mail.
- **A forward** (`Forward`). The card says that the original mail goes with it, and names its attachments. The saved draft holds the text of the original mail and no attachment, and the card says so. With no text, or with a text over `mcpResultMaxCharacters`, there is no Save as draft.
- **No card.** Code refuses the call with a reason for the model when the card cannot show the mail exactly: HTML, an attachment, a signature, or a thread argument in the call; a recipient that is not a plain address; an invisible or control character; no recipient; an original mail that code cannot read; a draft that has formatting, or is over `mcpResultMaxCharacters`.
- **The reads of the card** follow the [destination rule](#the-destination-rule). When the run may not read the mail service, there is no card. The read text does not go to the model.
- **The only way out.** The call runs only with the tap on its card. A direct call, a stored call, a Script, a Background Job, and an action of `make_proposal` cannot send a mail without that tap. A draft follows its own rule ([Private additions](#private-additions)).
- **A run that Billy starts** can only offer the card. It has the same content and the same tap.
- **The result.** Billy says "Sent." only when the result holds the id of the Outcome declaration. An error says that the mail was not sent. A timeout, a lost connection, or a result with no id says that Billy cannot confirm it. Code sends no mail again by itself. Code writes these words, and no model call runs after the tap. A card of a Background Job is different: the job gets the outcome in code words (`not confirmed` for an unclear one) and goes on.

## Private additions

Accepted in [decision 0127](../decisions/0127-private-additions-need-no-tap.md) and built ([#1062](https://github.com/kacperborowieckb/billy/issues/1062)). A Reviewed Profile gives a tool a `privateAddition` when its result reaches no other person and the Owner can delete it in the service. When the gate runs such a call with no tap is in [Approvals and trust](approvals-and-trust.md#private-additions).

- **The declaration.** It names the `item` in one word, the `onlyArguments` that such a call may set, the read of the item (`itemRead`: the tool, its id argument, and the fields with the version and the name), and optionally the `link` (the result field and the only origin that code shows). `ownItemArgument` names the item that a changing tool changes. The tool needs the kind `write`, a pin, and an Outcome declaration with an id. It has no mark that always asks and no mail card. The catalog check refuses each other form.
- **What is a private addition.** The live definition matches the pin, and each argument that is set is in `onlyArguments`. For Gmail these are the recipients, the subject, and the plain text. A draft with HTML, an attachment, or a signature gets a card.
- **Billy's own items.** After a confirmed addition, code reads the item and keeps its id and version in the table `mcp_own_items`. The Save as draft choice of a mail card does this too. Before a change, code reads the version again, once before the gate and once right before the write. When the item changed between the two reads, nothing is changed and the model gets the reason. When it is the same, only Billy wrote the item, and the change is a private addition. When the Owner changed it, when Billy did not make it, or when code cannot read it, the change gets a card. After a change on such a card, the next change also gets a card. A disconnect deletes the ids.
- **The result.** The Receipt has the item "Saved in Gmail: draft "<subject>" <link>" or "Changed in Gmail: ...". When the text of Billy does not name the item, code adds "I saved the draft "<subject>" in Gmail: <link>." ([Receipts and undo](receipts-and-undo.md#saved-a-change-that-billy-made-by-itself)). The name comes from the read of the item. With no id in the result there is no line, and the model gets the notice that the result is not confirmed.

## Server Questions

### The MCP Hub

- Billy supports the 2026-07-28 `input_required` flow only. The hub never waits for the Owner inside a call.
- The client sets `inputRequired: { autoFulfill: false }` and registers no elicitation handler, so a 2025-era server gets no capability. On a connection of the 2026-07-28 era, each call adds `_meta["io.modelcontextprotocol/clientCapabilities"] = { elicitation: { form: {} } }`.
- The outcome `InputRequired` holds the form, the `requestState`, and the arguments as sent. `retryTool` sends the frozen sent call, the byte-exact `requestState`, and one answer (`accept` with content, or `decline`).
- A retry takes the same path as a call, with the state checks and the Call Fingerprint check. A retry on a connection that is not in the 2026-07-28 era sends nothing and fails.
- The hub gives the SDK the live tool with no `outputSchema`.
- On an API key connection, code removes the key from the server message only. When the `requestState`, the input key, the field, a value, or a label holds the key, the question is unsupported and code sends nothing.

### Supported forms

- Exactly one input request, a form-mode `elicitation/create`, with exactly one field. The field is a single-select enum (`enum` with optional `enumNames` of the same length, or `oneOf` with `const` and `title`) with 1 to 10 values, or a boolean. A `required` list can name only that field.
- Two labels must differ after code cleans them and cuts them at 120 characters.
- Each other shape is unsupported. The hub sends nothing again, no Server Question exists, and the model gets a fixed reason.

### The Pending Approval

- A Server Question has `kind = 'server_question'`. It keeps each rule of a Pending Approval: the draft, the Delivery rule, no answer by text, the expiry (default 24 hours), the `ApprovalAnswered` Event, the retry with no model call, and one reply Turn.
- Its record holds the catalog id, the tool, the service name, the form, the `requestState`, the sent arguments, and the round. The retry sends the sent arguments, which include a Confirmation Argument that an Approve press set.
- The buttons are each value of the server, in its order. A boolean shows Yes and No. Billy always adds its own Decline button. A choice sends `accept` with the value. Decline sends `decline`. The answer is stored in `server_answer`.
- An expired Server Question sends nothing.
- Button data holds an index (`choose<n>`) or `decline`, and the id. It never holds server text. An `approve` or `reject` press never answers a Server Question, and a `choose` or `decline` press never answers an Approval.
- A retry that gets `input_required` again makes a new Server Question for the same call. After 3 rounds, the call fails with a fixed reason.
- A Billy Approval whose run gets `input_required` ends in the state `asked`.

### Where one starts

- **In a model Turn.** The model gets a code line, and the draft belongs to the Turn. After each model call, the new drafts get the current Trust Level of the Turn. A Restart, a failed model call, or a failed send deletes the draft.
- **After an Approve or an answer.** No model call runs. The draft belongs to the reply Turn and keeps the Trust Level of the answered Pending Approval. Recovery keeps only the drafts whose tool call id is the id of the answered Pending Approval.
- A call that both gates ask gets two taps: Billy's Approve, then the Server Question.
- Code never answers a Server Question from Auto-review, a rule, or the model, and from an Approve press only as [Declared confirm questions](#declared-confirm-questions) says. Auto-review never reviews one.

### Declared confirm questions

- A Reviewed Profile can declare that a tool always asks a confirm question and that the Owner's Approve press answers it: `confirmationAnswer` with one `field` and the accept `value` (`true`, or one enum value) ([#930](https://github.com/kacperborowieckb/billy/issues/930)).
- It applies to a call that the Owner approved and to the inverse call of an Undo. It does not apply to a call with no tap, to a Grant call, or to a call that answers a Server Question card.
- When such a call gets `input_required` with a supported form whose field is the declared field and whose values hold the declared value, code calls `retryTool` once and sends `accept` with that value. No model call runs, no card is made, and the Journal gets the call once.
- Each other shape keeps the rules above: an approved call makes a Server Question card, and an Undo changes nothing. A second `input_required` after the answer also keeps them. A denial of the service is an error result.
- A tool with a [mail card](#the-card-of-a-mail) never makes a Server Question card. A question of another shape ends the call as failed, and nothing was sent.
- Gmail `send_message`, `reply`, `forward`, `trash_message`, and `trash_thread` declare `approval_choice` with `ALLOW_ONCE`. Billy never picks "always allow".
- Google Calendar `delete_event` declares `approval_choice` with `ALLOW_ONCE`. The shape comes from Google's guide [Handle user approvals with form elicitation](https://developers.google.com/workspace/guides/mcp-elicitation): the field `approval_choice` is a string enum, and a delete offers `ALLOW_ONCE` and `DENY_ONCE`. The production traces do not store the form.

### What the Owner and the model see

- The header is Billy's code line for the call. After an approved call, it is the Owner Summary of that Approval, with no id. Code reads nothing again for it. A call with no Owner Summary keeps the code summary.
- Then the server message: Markdown removed, cleaned as an Owner Summary, cut at 600 characters, in quotes, and named by the service: `Google Calendar asks: "..."`.
- Button labels are cleaned and cut at 32 characters. When two labels look the same after the cut, a label looks like Decline, or a label is cut, code numbers the buttons and lists each label (up to 120 characters) under the question.
- The service name is cut at 64 characters. Billy's line is at most 1,500 characters, else code shows the generic line. The question part is at most 2,000 UTF-16 code units. A longer question is unsupported and code sends nothing.
- The model gets only code text: `<service> asks the Owner to confirm <tool>`, the id, and the rule not to try the action again with another write tool after a deny. It never gets the server message or the labels.
- The model and the Owner's status line get a choice number: `choice <n> of <m>`, or `decline`. Code checks the action, not the text, so a server value named `decline` is not a Decline. The status line after an answer is, for example, `Answered choice 1 of 2, done`, or `Declined`.
- The reply Turn gets the choice number and the outcome: `executed`, `failed` with the error text inside the markers, `unconfirmed`, or `asked`.
- **Journal.** `ApprovalPending` holds the catalog id, the tool, and the field name. `ApprovalAnswered` also holds the value code: the value when it is a plain code (1 to 64 letters, digits, `_`, `.`, or `-`), else a fixed text. Decline has the value code `decline`. Neither holds the server message or the labels.

## Web Search

- `search_web` is our own tool, with the same wrapper and gate as each other tool. Its call class is `Read`.
- One module, `WebSearch`, calls the Workers AI binding (`env.AI.websearch()`) through the AI Gateway. It sends the gateway id, the provider, the query, and the limit, and no `byokAlias`. It has a timeout (`webSearchTimeoutMillis`, 15 seconds) and no retry.
- The query is at most 1,024 characters. The limit is 1 to 10, default `webSearchDefaultLimit` (5).
- The Operator sets the provider in `WEB_SEARCH_PROVIDER`: `exa` (shipped), `ceramic`, or `linkup`. `linkup` is the choice for zero data retention: Exa keeps the queries ([0110](../decisions/0110-web-search-ships-exa.md)). A Turn with a missing or unknown value fails and names the value.
- **Off.** `WEB_SEARCH_PROVIDER` set to `off` is for an Instance with no Cloudflare credits ([0153](../decisions/0153-a-second-model-path-with-an-anthropic-key.md)). It does not depend on the model path. No run then has `search_web`: not the chat, a Side Session, a Job Turn, or a Part. The system text says that Billy cannot search the web and that he says so when a request needs a search (`webSearchOffRule`). Goals then have no research ([Goals](goals.md#the-question-before-a-web-search)).
- Code sends the query that the model writes, with no rewrite to keywords ([0110](../decisions/0110-web-search-ships-exa.md)).
- Each result has a URL, a title, and a short description, each inside the Untrusted Content markers. No page content.
- Each call that code sends names the destination `web-search`. A catalog id cannot hold `-`, so this id is never a Connection. After a read of an own account in the run, a search asks or is denied ([The web after private text](#the-web-after-private-text)).
- The Approval line is `Web search with <provider>: "<query>"`. A character that the Owner cannot see is written as its code point.
- An approved search runs once.
- **Usage.** Each search that code sends writes one Usage row with the task `web_search`, no model id, no tokens, the Event id of the Turn, and the cost `webSearchCostUsd` of the provider (list prices: `exa` $0.007, `linkup` $0.005, `ceramic` $0.00025). A search that the provider answered writes the row: `ok`, `empty`, and `failed` with `invalid_response`. A search that the provider did not answer (`timed_out`, `http_error`, `request_failed`, `binding_unavailable`) writes no row. The [Owner Cost Limit](conversation-and-turns.md#owner-cost-limit) counts the row. A Job Turn search counts in the cost of its job.
- **Records.** Each search that code sends appends one `WebSearched` Journal Entry: the Event id, the provider, the status (`ok`, `empty`, or `failed` with a fixed reason), and the result count. A search that finds no binding is `failed`. When the Journal write fails, code logs the error and keeps the outcome.
- No Journal Entry, Trace, log line, or metric holds the query or the result text. A Trace keeps the call with a removal mark in place of the query, and the provider and the result count in place of the results. Code removes the query from an Approval line in the tail of a Trace.
- These rules cover only records about a search call. A reply that uses a result must name its URL ([0051](../decisions/archive/0051-web-search.md)). The descriptions of `search_web` and `read_page` ask for it. No code check enforces it (see Known limits). The reply follows the rules of each reply.

## Page read

[Decision 0111](../decisions/0111-page-read-and-found-url.md).

- `read_page` is our own tool, with the same wrapper and gate as each other tool. Its call class is `Read`. Its input is one URL (`http` or `https`, at most 2,048 characters, no white space, and no user name or password) and an optional `find`: words to look for in the whole page. `find` stays in Billy: the page server never gets it, and a Trace does not hold it.
- The Owner message Turn, the Side Session (Scheduled Task, Proactive, and Trigger Turns), and the Job Turn have the tool.
- One module, `PageReader`, calls the Browser Run quick action `/markdown` on the Worker binding `BROWSER` (`env.BROWSER.quickAction("markdown", ...)`), for static and JavaScript pages. It waits for `networkidle2` with the navigation timeout `pageNavigationTimeoutMillis` (20 seconds) and `bestAttempt`. Code stops the read after `pageReadTimeoutMillis` (30 seconds). There is no retry and no plain `fetch()` path. Browser Run always signs its requests as a bot, and its IP address cannot be changed.
- **Image markup.** Code replaces each image of the Markdown with its alt text, for `read_page` and for a page watch. Links keep their targets, because the found-URL rule needs them.
- **Output.** The Markdown cut at `pageReadMaxCharacters` (20,000) with a `truncated` flag, the final URL, and the character count before the cut. A cut never ends inside a URL: code removes the cut URL, because a part of a URL must not become a found URL.
- **Output with `find`.** It changes only a page that is longer than the cap. `markdown` is then the first part of the page (half of the cap), and `excerpts` is the text around each match after that part. Matches ignore case. The matches share the rest of the cap equally, an excerpt starts and ends at white space (so each URL in it is whole), and `matchesNotShown` counts the matches that did not fit. All text together stays in the cap. An empty `excerpts` means that no word is in the rest of the page.
- The URL, the Markdown, and the excerpts are inside the Untrusted Content markers. A Script that calls `read_page` gets the same fields without the markers.
- **Failure.** HTTP 403 of the page or a check screen is `blocked`, also with status 200 ([the check screen rule](browser.md#the-check-screen-rule), the same rule as in the Browser Task). So `read_page` never gives a known check screen as the page, and a page watch never gives it to its Script. In the other cases, HTTP 429 is `rate_limited`, another status of 400 or more is `page_error`, and code also has `timed_out`, `request_failed`, `invalid_response`, and `binding_unavailable`. A page with only white space is `empty`. For `blocked` the model gets a fixed text of its own: the site showed a check or a block page, another read now gives the same, and a browser sometimes gets the page, with no promise. It names `run_browser_task`, and `start_background_job` for a run that does not have the browser. A Script gets the kind `blocked`, and the Script API says the same. For each other failure the model gets one fixed text: tell the Owner that the page could not be read, and never answer as if it was read. A failed or empty read gives no source.
- **Destination.** Each call names `page:<host>` for the host of its URL. A catalog id cannot hold `:`, so this id is never a Connection. A result with page text makes `page:<host of the final URL>` a source.
- **Found URL.** A URL is found when its address is in one of three places: the Owner words of the Turn; a `search_web`, `read_page`, or `run_browser_task` result of the same run, and for a Background Job also a result of these tools that the Owner approved in an earlier step ([Approved reads](background-jobs.md#approved-reads)); or the links that code kept of an ended job that read outside text only from the web, after the run read a File of that job with `files` op `read` ([0151](../decisions/0151-a-job-gets-the-results-of-earlier-jobs-and-a-web-result-keeps-its-sources.md)). Code finds URLs in a text by their shape (`http://` or `https://` up to white space, `<`, `>`, a quote, or a backtick). A found URL also counts with its closing punctuation (`.,;:!?)]}*_`) removed.
  - **Same address.** Two spellings are the same address when the URL standard gives them the same scheme, host, and port, and the rest is equal. Examples are upper and lower case of the scheme and the host, the Unicode or ASCII form of the host, and a default port that is written or left out. An empty path is equal to `/`. The path, the query string, and the fragment must be equal character by character, so a `/` at the end of a longer path, percent-encoding, and the case of letters there make another URL. A URL with user info has only its exact string.
  - **What code opens.** `read_page`, a page watch, and the start page of a Browser Task open the one spelling that code compared (`pageAddressOf`), not the spelling of the model, so the spelling cannot carry data.
  - A shorter part of a URL, a changed character, or an added path or query string is not found. Text of a forwarded message, a Note, an MCP result, and a tool input finds no URL.
- **The gate.** In a run that read no outside text, any URL is read with no tap. In a run that read outside text:
  - a found URL is read with no tap (gate decision `RunFoundUrl`, metric path `found_url`);
  - a URL that is not found asks with the card `Read <host>: <url>` in an Owner message Turn, also when its host is a source. A character that the Owner cannot see is written as its code point;
  - a Side Session and a Job Turn deny such a call (denial code `url_not_found`).
- An approved read runs once.
- **Usage.** Each read that Browser Run answered with `X-Browser-Ms-Used` writes one Usage row with the task `page_read`, no model id, no tokens, the Event id of the Turn, and the cost of that time at `browserRunHourCostUsd` (0.09 USD for each hour). A failed read with the header writes the row too. A read with no header writes no row. The [Owner Cost Limit](conversation-and-turns.md#owner-cost-limit) counts the row.
- **Records.** Each read that code sends appends one `PageRead` Journal Entry: the Event id, the host (a content field), the status (`ok`, `empty`, or `failed` with a fixed reason), and the character count without image markup, before the cut. When the Journal write fails, code logs the error and keeps the outcome.
- No Journal Entry, Trace, log line, or metric holds the path or the query string of a URL, or the page text. A Trace keeps the call with the host and a removal mark in place of the URL, and the status and the character count in place of the result. Code removes the URL from an Approval line `Read <host>: <url>` in the tail of a Trace. These rules cover only records about a read; the reply and the Owner words follow their own rules.
- **Storage.** The storage manifest has the `BROWSER` binding and the external store `page-host-logs` with `keep`. The Forget reply names the logs of the websites of the pages that Billy read.
- No Script page binding: `run_script` gets no page source.

## Connect

### In the chat

- `connections` op `connect` (`read`, Owner message Turns only) checks the catalog id, refuses a `ready` Connection, and stores a connect request for the Turn. It changes nothing else.
- After the reply of the Turn is confirmed, code sends the Connect button as its own message through the Channel capability Owner proof link (`sendOwnerProofLink`). Telegram uses a `login_url` button to `EDGE_PUBLIC_URL` plus `/mcp/connect?c=<catalog id>&r=<routing id>`. The app shows a button that opens the same path on its Instance with an app Owner proof token ([Mobile Channel](mobile-channel.md#owner-proof-link-in-the-app)). If the button cannot be sent, code sends a text that asks the Owner to try again.
- **Data notice.** An entry whose service holds private text can have `dataNotice` with `text`, the noun for that text, for example `mail`. Before a Connect button of such an entry, code sends one message of its own: Billy sends the text that it reads to the AI model, the debug records (Traces) keep it for the retention period (`traceRetentionDays`, 30 days), and, for an Owner who joined with an Invite, the person who runs the Instance sees it only in the runs that the Owner shares with [`/feedback`](conversation-and-turns.md#feedback), which stay until that Feedback is closed. The message is separate, so the app shows it too. When Telegram or the app does not confirm it, code sends no button, only the text that asks the Owner to try again. A Reconnect button has no notice.
- Only a successful call of the tool in the Turn, or a tool result that says that code adds a Reconnect button, makes the button. The button for a Connection in `needs sign-in` says "Reconnect <name>". A request is keyed by Turn and catalog id, so a Turn has each button once.
- The model never writes a link. The system text tells it to call `connections` op `connect` first for each service that is not ready, also after an earlier button, and never to say that a button comes in another case. The tool is a Deferred tool, so this rule is in the system text and not in the tool description, and it names the input `connection`.
- **An entry that the Instance has not set up.** An entry with `PreRegisteredClient` is set up only when `MCP_OAUTH_CLIENTS` holds a readable client for its catalog id. `connections` op `connect` refuses it with "<service> is not set up on this Instance." and stores no connect request. A Connection that exists keeps its line and its state.

### Owner proof at the Edge

- `GET /mcp/connect` and `POST /mcp/connect` check an Owner proof: an app Owner proof token of a Device of an active Owner, signed for `/mcp/connect` ([Mobile Channel](mobile-channel.md#owner-proof-link-in-the-app)), or the Telegram login data, never both. They check the Telegram login data: the HMAC-SHA256 signature with the key SHA-256(bot token) over each field except `hash`, `c`, and `r`, an `auth_date` not older than 10 minutes and not more than a minute in the future, and a Telegram user id that is the Channel Identity of an active Owner.
- The Edge finds the Owner of a login in the primary Directory database.
- The Edge refuses a login or a token whose Owner has another routing id than `r`, so a forwarded button starts nothing.
- Each failure gives one error page and starts nothing. The hub is not called.
- **GET shows, POST starts.** The GET only describes the consent: the server name from the catalog, the origin of the authorization endpoint, and the client mode. The POST starts the sign-in. The consent page repeats the login fields or the token, so the POST proves the Owner again with no cookie.
- **The time zone of the connection.** After a valid Owner proof, the GET gives the time zone of the request (`request.cf.timezone`) to the Personal Agent, which uses it only to replace a guessed zone ([Schedules and proactivity](schedules-and-proactivity.md#time-and-time-zone)). A missing or unknown zone or a failure changes nothing, and the page opens. The page has no script.
- The hub uses up the proof id (the login `hash` in lowercase, or `app-token:<nonce>` for a token) at the first POST that passes discovery, inside the queue of the entry. It keeps the used proof for 15 minutes.
- The POST answers a page that goes to the authorization URL at once (`meta` refresh) and holds a "Continue to <server>" link. The policy stays `form-action 'self'`. No Edge page redirects after a form.
- The pages are `no-store`, send no referrer, and cannot be framed.
- The Operator runs BotFather `/setdomain` for the Edge domain and sets `EDGE_PUBLIC_URL`.

### Sign-in Methods

- `signIn` of the entry names the method. With no `signIn`, the hub uses OAuth.
- **OAuth client order:** an Operator Client, then CIMD, then DCR with a public client (`token_endpoint_auth_method: none`). CIMD needs server support and an HTTPS Edge origin. Its client id is `/oauth/client-metadata.json` of the Edge. With no mode, the start fails.
- **Operator Clients** come from the optional Worker secret `MCP_OAUTH_CLIENTS`, never from the catalog: a JSON object from a catalog id to `{"issuer", "client_id", "client_secret"}`. The secret is optional. Discovery of another issuer starts nothing. An unknown key makes the value unreadable.
  - With a secret, each token, refresh, and revocation request uses `client_secret_basic` when the server lists it or lists no method, else `client_secret_post`. Any other server starts nothing. A client that names one method in `token_endpoint_auth_method` starts nothing at a server that does not list it.
  - An Operator Client also applies to an entry with no `signIn`.
  - An entry with `PreRegisteredClient` and no client starts nothing.
- **A DCR client secret.** If a DCR server returns a client secret, the hub seals it and sends it in the way that the registration names (`client_secret_basic` by default, or `client_secret_post`). Any other method fails the start before the redirect.
- **API Key.** The consent page shows the host that gets the key and one password field. The Edge removes the field before it checks the login data and gives it only to the hub RPC `connectWithApiKey`. The hub accepts 1 to 4,096 visible ASCII characters. A refused value uses up no login. The hub uses up the login proof, ends a live connection of the entry, seals the key, and connects in the queue. A connect that fails deletes the key.
  - The key goes in `Authorization: Bearer <key>`, or in the header and prefix of the entry.
  - The hub replaces the key with `[redacted]` in each tool definition and result before it leaves the hub.
  - The Owner changes a key with a disconnect and a new connect, or at the Reconnect button. No route or tool takes a key in the chat.

### OAuth

- **Discovery.** The hub finds the authorization server from the protected resource metadata of the server URL (RFC 9728, with the server origin as the fallback), then the authorization server metadata (RFC 8414, then OpenID configuration). It requires PKCE S256. Each endpoint (authorization, token, registration, revocation) must be a public HTTPS address.
- **Issuer.** Discovery compares the `issuer` of the metadata with the selected issuer as exact text. The only exception is the slash of an empty path: `https://accounts.google.com/` and `https://accounts.google.com` are the same.
- **Scope.** The `scope` is the first of: `authorizationRequest.scopes` of the entry; the `scope` of the `Bearer` challenge of the first unauthenticated request; `scopes_supported` of the protected resource metadata. With none, the request has no `scope`, and the hub removes a `scope` from the query of the authorization endpoint. The hub merges no lists, adds no `offline_access`, and a DCR registration names no scope.
- **Provider parameters.** `authorizationRequest.parameters` go on each authorization request and on no token, refresh, or revocation request. The catalog check refuses a parameter that the hub sets itself, `request`, `request_uri`, `response_mode`, a name with characters other than lowercase letters, digits, and `_`, and an authorization request on an API key entry.
- A change of the scopes or the parameters of an entry asks for no new sign-in.
- **The request** has `response_type=code`, the client id, the redirect URI `/oauth/callback` of the Edge, the S256 challenge, `resource`, `state`, and the scope and parameters.
- **State.** The state is `<hub routing id>.<nonce>`. The routing id is the Durable Object id string of the hub, not the Owner Id. The nonce is 32 random bytes, base64url.
- **The pending request** holds the catalog id, the sealed code verifier, the client id, the redirect URI, the issuer, the server origin, the Owner Id, and an expiry of 10 minutes, under `oauth:<nonce>`. The hub deletes expired ones at each start.
- **A start** does discovery and registration outside the queue. Then, inside the queue, it checks the recorded Connection again, stores the pending request, and sets the state `authenticating`. A start that finds a recorded Connection stores nothing and shows the already-connected page. A start whose epoch moved, or that finds the removal marker, stores nothing. The start of a reconnect does not tell the Personal Agent `authenticating` when the state is `needs sign-in`.
- **Callback.** `GET /oauth/callback` reads `state`, `code`, `iss`, and `error`. The Edge finds the hub with `idFromString` of the routing id (64 hex characters) and passes the values. The Edge does not exchange the code.
- Inside the queue, the hub checks in this order: the nonce exists and has not expired, the `iss` agrees, and the callback has a `code` or an `error`. A failure changes nothing, and the pending request stays. A good callback deletes the pending request first, then exchanges the code.
- **`iss` (RFC 9207).** When the callback has an `iss`, it must equal the issuer of the metadata. When it has none, the hub accepts it only if the server did not promise one.
- A callback with `error`, and a failed exchange, set the state `failed`. The Owner asks Billy to connect again.
- **Token exchange.** The hub sends the code, the redirect URI, the client id, the code verifier, and `resource` (RFC 8707). The token type must be Bearer.
- A completion for an entry with a recorded Connection is refused before the exchange, so the live Connection, its account label, and the stored tokens always describe one account.
- **Replay.** The hub writes `settled:<nonce>` (15 minutes), the sealed tokens, and `latest-exchange:<catalog id>` in one storage write. A second callback with the same state finds the marker. It shows the success page, or it finishes the connect with the saved tokens and makes no token request. A replay of an earlier attempt that a later attempt replaced is refused. A replay must pass the same `iss` check.
- **After the exchange.** The hub connects with the new token, lists the tools, records the Connection, and calls `receiveMcpConnected` with the nonce as the completion id. If the call fails, the hub removes the record. A failed connect after the exchange sets `failed`, and the sealed tokens stay until a new connect replaces them.
- The Personal Agent checks the completion id, stores the tool copy, sets `ready`, and writes `McpConnectionAdded` (event id `mcp-connection-added:<completion id>`) in one transaction. Then it sends "Connected <name> (account <label>)". A known completion only sets `ready`.
- The account label is `account_name`, else `workspace_name`, else the `email` claim of the `id_token`, of the token response, with control characters removed and cut at 80 characters. The hub replaces the client secret, the code, the code verifier, and the tokens in it with `[redacted]`. With no label the message is "Connected <name>". After a first connect, [the first look](#the-first-look) follows. Code reads the `id_token` only for the label: it comes from the token endpoint over TLS, code checks no signature, gives it no authority, and does not store it.

### The sealed store

- The hub keeps no secret in the SDK storage. `SealedOAuthProvider` reads and writes `tokens:<catalog id>`, `client:<catalog id>`, and `api-key:<catalog id>`.
- Each record is sealed with AES-256-GCM, a random 96-bit nonce, and the key id: `v1.<key id>.<nonce>.<ciphertext>`. The associated data is the Owner Id, the catalog id, and the purpose, so a copied record does not open.
- The key is the Worker secret `MCP_SEALING_KEYS`: `<key id>:<base64 of 32 bytes>`, separated by commas. The first key seals. Each key opens. To rotate, add a new first key and keep the old one.
- A missing or invalid secret makes a connect fail with a logged error that names no value.
- **Origin binding.** A sign-in is bound to the origin (scheme, host, port) of the `serverUrl`. The token record holds `server_origin`. The API key record is `origin-bound:` and the sealed key with its origin. A refresh keeps the stored origin. A change of only the path or the query keeps the sign-in.

## The first look

Accepted in [decision 0169](../decisions/0169-the-first-look-is-a-read-only-run-that-answers-the-connect-tap.md). The code is in `apps/agent/src/first-look` and `personal-agent/fired-first-look.ts`.

- **The promise.** The message of a Connect button for a service that was never connected says that Billy takes a first look, tells at most two things, and only reads. A Reconnect button, and a Connect button for a service that was connected before, do not say it.
- **The start.** The transaction that writes `McpConnectionAdded` sets one one-time `FirstLook` Schedule, 30 seconds later (`firstLookGatherMillis`). A repeated completion, a reconnect, and a connect after a disconnect set none.
- **Two services close together.** A second first connect adds its service to the waiting Schedule and moves its time. When the look already runs, it ends before its message, and the moved Schedule looks at all the services.
- **The run** is a Side Session with only `find_mcp_tools`, `call_mcp_tool` for reads, and `make_proposal` for at most one Proposal. It is an answer to the tap of the Owner: Quiet Hours, the Send Budget, and the [Pause of own work](own-work.md) do not hold it.
- **No outside text at the start.** The Run block quotes only the recent chat messages of the trust `owner` that hold no Untrusted Content marker, and lists only the open Proposals with no outside text. The Owner Context Block leaves out the text of an `untrusted` Routine. So a forward or an open card of the Brief does not make the look `untrusted`, and does not stop its reads.
- **The report** is one message in the [voice and the Detail Level](identity-and-voice.md) of the Owner, with at most two things from the data, or one short line when nothing matters. For each service with no successful read, code adds a sentence that says that the read failed.
- **In the onboarding**, the voice card follows the look, with each outcome ([Onboarding](schedules-and-proactivity.md#onboarding)).
- **No look.** At the Owner Cost Limit, code says that it took no look and gives the reason. A service that is no longer `ready` is left out, and with no service left Billy sends nothing.
- **What stays.** The Conversation gets a fixed sentence of code with the id of a File, and the trust `owner`. The File holds the report, with the origin `first_look` and the trust `untrusted`. The open Approvals section names a Proposal of the look only by its id, so the next Turn starts trusted.
- **The end.** `endFirstLook` writes one `FirstLookEnded` Journal Entry with the services and the outcome (`reported`, `failed`, `not_delivered`, `cost_limit`, `no_service_left`), and completes the Schedule in the same transaction. A service with this entry gets no second look, also after a restart.

## Token refresh and needs sign-in

- `McpConnectionHealth` is the only code that reads tokens to refresh them or moves a Connection to `needs sign-in`. The SDK never refreshes: each MCP request goes through `authorizedFetch`, which adds the sealed access token.
- The hub state of a Connection is `connection:<catalog id>` (`ready` or `needs_sign_in`) and `last-error:<catalog id>`, written by `McpConnectionLedger`.
- **Refresh.** A request with an access token within 60 seconds of `expires_at_millis`, or a 401 answer, asks for a token inside the queue. If the stored token is not the one that the caller used, the caller gets the stored token with no request. Otherwise the hub sends one `refresh_token` request with the client authentication and `resource` of the exchange. A response with no refresh token keeps the old one. The request is retried once with the new token.
- **Moves to `needs sign-in`:** a 400 or 401 with `invalid_grant`, `invalid_client`, or `unauthorized_client`; a missing refresh token; a second 401 after a refresh; a 403 with `insufficient_scope` (with no refresh); and a 401 or `insufficient_scope` for an API key. The move deletes the sealed tokens or the key.
- **A changed sign-in.** Before each request, and before a connect under the queue, the hub compares the stored sign-in with the entry and the Operator Clients. The origin check comes first. A stored sign-in for another origin, or with no origin, moves to `needs sign-in`, also while the Operator Client is unavailable. The hub sends no credential of that record to the new address. These also move to `needs sign-in`: an issuer, client id, client secret, or `token_endpoint_auth_method` that differs, an Operator Client that is added or removed for an entry with no `signIn`, and a changed sign-in method.
- A callback checks the client and the origin of its pending request before the token request. A mismatch sends no code, stores nothing, and sets `failed`.
- While `MCP_OAUTH_CLIENTS` is unreadable, or a `PreRegisteredClient` entry has no client, the hub keeps the tokens, fails the call, and records `operator_client_unavailable`.
- **Other failures** (network, deadline, 5xx, a body that is not a token response, a failed save) leave the state `ready`, write the last error `unavailable` or `failed`, and fail the call.
- A connect that holds the queue does not refresh. Its requests use the stored token, and a 401 fails the connect.
- **Personal Agent.** The hub tells the Personal Agent `needs_sign_in` at the move and again when a call finds it. `McpConnectionStateChanged` is written at each change of the stored state, in the transaction of the change.
- **Last error.** The hub keeps one record for each Connection: the phase (`token_exchange`, `connect`, `refresh`, or `request`), a fixed reason, the HTTP status, and the time. It holds no server text and no token. The Operator reads it through the hub RPC `lastError`.

## Disconnect

- `connections` op `disconnect` (`change`, Owner message Turns only) asks the hub to disconnect. It first waits for the Approval of the Owner ([approvals-and-trust.md](approvals-and-trust.md)). Then the Personal Agent removes its record, tool copy, connect requests, and read ids, makes each open Pending Approval of that Connection due at once, and writes `McpConnectionRemoved` (the Connection and the revocation result) in one transaction. It drops the Connection from the tool snapshot of the Turn.
- The hub never calls the Personal Agent for this. A tool with an external effect runs its work outside the transaction and records its result in a transaction after it.
- **The hub steps, in the queue:** (1) read the sealed tokens and the client record; (2) in one write, delete the tokens, the client record, the Connection record, the last error, `latest-exchange`, each pending request and settled marker of the entry, and write the removal marker `removing:<catalog id>`; (3) end the live connection, with a deadline of 3 seconds; (4) revoke at the provider.
- The tool then calls `acknowledgeRemoval`. The marker holds `pending`, then the revocation result. A repeated disconnect with no credentials returns that stored result. The marker has no time limit. While it lives, an OAuth start and the Operator add answer "unavailable". A repeated disconnect, or a connect request when the Personal Agent has no record, clears it.
- **Revocation.** The hub keeps `revocation_endpoint` only when it is a public HTTPS address. It sends RFC 7009 requests for the refresh token and the access token, in parallel, with the client authentication of the token endpoint. A status that is not 2xx, a network failure, and a deadline give `failed`. No endpoint or no token gives `not_attempted`. A failed revocation never stops the deletion. A disconnect revokes at the endpoint of the stored sign-in.
- When the revocation failed, the tool result tells the model to say that the Owner can remove Billy in the settings of the service. For an API key, the result always says that the key still works at the service until the Owner deletes it there.
- A refresh or a recovery from a 401 after a disconnect finds no Connection record. It answers "not connected" and never writes `needs sign-in` for a removed Connection.
- A disconnect that finds nothing is not an error. It repeats the steps.
- A Pending Approval of the removed Connection shows "This expired" at Approve and runs nothing, also after a reconnect.
- **Owner removal.** The hub RPC `removeOwnerStorage` ends each connection under its queue and deletes the whole hub storage.

## The Owner Context Block

- It lists the Connections with their catalog ids, names, and states, the entries that the Owner can connect, and the entries that are not set up on this Instance. All text comes from the catalog.
- A state change replaces the block one time. The system text and the tool definitions do not change with the Connections.

## Logs

- Each failed or unavailable end of an OAuth start, a callback, a token exchange, a connect, a completion, and a call writes one `MCP failure` warning with the phase and a fixed reason code.
- The hub writes one `MCP call` line for each call. It names `input_required` and marks a retry. The Personal Agent writes an `Approval path` line for each finished run and for each branch that runs nothing. Each stored tool list writes an `MCP tool catalog` line.
- No log line holds an argument, a result, a description, a message, a token, a code, an account name, or other server text.

## Known limits

- The threading of a reply that goes out through the send tool, and a stable raw form of a draft, are proven only on the fake Gmail server. [#1066](https://github.com/kacperborowieckb/billy/issues/1066) is the proof with a real account.
- Gmail adds the original mail to a draft that is a reply (`replyToMessageId` of `create_draft`), so a draft that Save as draft made can hold more text than the card. Nothing is sent, and a later send of that draft gets its own card.
- That Gmail gives a draft a new `messageId` for each change is proven only on the fake Gmail server. Code uses it as the version of a draft. [#1066](https://github.com/kacperborowieckb/billy/issues/1066) is the proof with a real account.
- Gmail has no change of a draft with a condition on its version. So an edit of the Owner in the short time between the last version check and the write, or between the write and the read of the new version, is not seen.
- A read of a mail gives no Reply-To address, so a reply goes to the From address. The card shows it.
- An original subject with an invisible character gives no card for a reply or a forward.
- Billy does not send a draft with formatting, a link, or the quoted original mail of a reply in HTML. The Owner sends it in Gmail.
- No real Gmail sign-in or call is proven yet. The proof uses a fake server with the real tool definitions. Google can end the Google Calendar sign-in of the same account when Billy revokes the Gmail token of the same client, because Google revokes a combined authorization as a whole. Then the Owner signs in to the Calendar again. The same can happen to Gmail after a disconnect of the Calendar.
- Only the tool description asks for the URL in a reply that uses a Web Search result. No code check enforces it.
- A server can change the meaning of a tool with wording only, for example in the description of an argument, and the re-pinned call then runs. The model did not read the new text in that Turn, so the call cannot do more than the same call with the old text, but it can do something else than the Owner expects. The pins and the stop on a changed meaning are the control.
- The outbound guard checks the host text. It cannot stop a name that resolves to a private address. Treat it as one layer.
- A person who gets the Owner's signed login URL and posts it within 10 minutes can start a sign-in. The tokens reach the Owner's hub only after that person signs in with their own account.
- A callback with a routing id of the right shape wakes a hub even when no Owner has it. A hub that a callback creates has no name, so its connect fails with `durable_object_has_no_name`. The real behavior after an eviction between consent and callback is not proven.
- A new sign-in is bound to the origin at the time of its POST. A deploy between the consent page and the POST binds it to an origin that the page did not show.
- The SDK keeps one standing GET stream for notifications with no deadline. A close that never settles leaves an inert record until the next wake.
- Code does not read the words of a reply. The model can say that a Connect button comes when no button comes.
- A pin covers the description and the input schema, not the title or the annotations. A server can change a hint of a pinned tool, and the call follows it unless the profile sets a class or a mark. Neither the pin nor the check at call time sees a server that changes what a tool does and keeps its definition.
- A new version of the AI SDK that computes fingerprints in another way makes each pin differ and makes each waiting Pending Approval of an MCP call run nothing. This fails closed.
- Pins and marks come from one Notion workspace and one Calendar tool list. A workspace with another definition gets no match.
- A server that nobody reviewed can mark a send, a payment, or a delete as not destructive. The call still waits for the Owner when it is `Lasting`, but an `Undoable` one runs. A new tool of a reviewed server has no marks until the Operator adds them.
- The Notion mention mark reads only the arguments. It does not see a template or a copied page. `notion-create-attachment` with a source URL makes Notion request that URL, and it is `change`.
- The destination rule does not stop data that goes to a source. An instruction in content of A can send data to B when both are sources, and a `read` to A can carry Owner data to A. A forwarded message next to a source Connection can steer a call to that Connection with no button.
- Text of one own account can steer a read of another one with no button. A search in a later Turn can carry private text from a reply of Billy, when an earlier row has `web-search` as a source ([0125](../decisions/0125-own-accounts-together-and-the-web-after-private-text.md)).
- A Pending Approval that a Turn Context Block lists adds no source. The reply row of the Turn that made it holds the sources.
- No real Notion server ran the Owner Summary reads, and no real Calendar server ran the name read. A reply format that differs shows the failed-read line. A restore line shows no comments and names the page by the argument of the model. When Notion cuts the change list itself, the count of the other changes is too low. Two objects with the same name look the same. An event with no title shows as a name that code could not read. The line does not say whether an event id means one event of a series or the whole series. The state can change between the read and the press.
- The era that Google negotiates and its expiry of `requestState` are not proven. A late answer that the server refuses is a failed call.
- A Turn that becomes `untrusted` after a call, in the same model call, marks its own Server Question `untrusted` too.
- The list of arguments that a command needs can go out of date. Then code refuses a call that the server would accept, until a deploy. A server that adds another confirmation argument needs a profile change.
- `notion-update-sidebar-tabs` can remove tabs and shortcuts. It has no `deletion` mark, so a server that marks it not destructive makes it `change`. The draft shows that change.
- The Owner Summary and the `server_question` column of `pending_approvals` hold server text. A Forget redacts both in each Pending Approval of its plan ([storage-and-forget.md](storage-and-forget.md#the-forget-executor)). The MCP Hub stores neither.
- The search provider sees each query, also one that an instruction made. AI Gateway logs of the Operator can keep the query. A Trace whose tail held a search has a tail that differs from what was sent, so a replay reports the tail as changed. No test calls a real provider.
- A page lists URLs, and the model chooses one. A read of a found URL tells the page author which one, also when an instruction made the choice, and a chain of pages can ask for a choice on each page. The server of a page sees each read and its URL. A client-side redirect can leave the final URL, and so the source, on the first host ([0111](../decisions/0111-page-read-and-found-url.md)).

- The undo of a service write cannot see a later change of the item in the service. It removes a calendar event also after the Owner or a guest changed it.
- When the Conversation holds text of another Connection and Gmail is not a source, a label change waits for one tap ([the destination rule](#the-destination-rule)). A mail read next to that text is an own account read, and it does not make Gmail a source.
- The undo of a label change reads nothing. It puts back the labels that the change took away, also when the Owner changed them later in Gmail.
- Google says that `label_thread` also reaches later mails of the conversation. The undo changes only the mails that code read before the change, and Google documents no tool that ends the effect on later mails. So a mail that comes after the undo can get the label. The read leaves out drafts, so a draft can keep the label. [#1066](https://github.com/kacperborowieckb/billy/issues/1066) must check both with a real account.
- The Approval line of a label change shows the id of a label of the Owner, for example `Label_7`, not its name.
- The confirm question, the empty results, and the tab rule of Gmail come from the documents of Google and a fake server. [#1066](https://github.com/kacperborowieckb/billy/issues/1066) is the proof with a real account.
- An undo of a created event with guests runs with no button, and Google can email the guests about the delete.
- A reset after the service call and before the end of an undo in words, or of a tap on an Undo button, can send the inverse call a second time, because code runs the Turn or the press again. A service that already removed the object then reports an error, and Billy says that it could not undo it. A repeated label change sets the same labels again and succeeds. An undo that the Owner approved with a tap runs at most once: after a reset it is not confirmed.
- The Turn Context Block leaves out a service change whose inverse tool no longer equals its pin or whose Connection was removed. It keeps one whose Connection needs a new sign-in, so that an undo of it gives the Reconnect button.
- No real Google Calendar server ran an inverse call. A result that holds the event id in another place gives no undo.

## Why

- **A separate hub and a lazy connect.** Wakes, alarms, and presses stay free of network work, and SDK types stay behind one port. One queue for each entry makes each sign-in, refresh, and disconnect one state machine. See [0036](../decisions/archive/0036-mcp-connections.md).
- **Code decides where data goes.** Sent data cannot be taken back, and a reviewer model is weakest against text in arguments. The source rule asks when data can move to a second destination. See [0040](../decisions/archive/0040-source-connections.md). A read of a second own account shows nothing to a stranger, so it runs. A web query can carry private text out, so the web closes after a private read. See [0125](../decisions/0125-own-accounts-together-and-the-web-after-private-text.md).
- **Annotations give the kind, marks keep the button.** When every write asks, the Owner taps without reading. Sends, permission changes, payments, and deletes reach other people or cannot be undone, so they always ask. See [0046](../decisions/archive/0046-annotation-risk-classes.md).
- **One data file for each server.** A server review must be one command and one diff, and the draft takes no safety decision. See [0048](../decisions/archive/0048-reviewed-profile-data-files.md).
- **Two stored lines.** The Owner can confirm only what the Owner sees, and the model must never get server text through a Pending Approval. See [0049](../decisions/archive/0049-owner-summary-from-service-reads.md) and [0057](../decisions/archive/0057-calendar-approval-lines-name-the-event.md).
- **The server asks its own question.** Only the server knows when it asks, and only the Owner can answer what the Owner saw. A kind of Pending Approval reuses its delivery, expiry, and answer rules. See [0050](../decisions/archive/0050-server-questions.md) and [0081](../decisions/archive/0081-live-test-fixes-507.md).
- **Web Search is our own tool.** A built-in search of a provider sends the query inside the model call, where the gate cannot see it. See [0051](../decisions/archive/0051-web-search.md).
