# 0073: A bounded read runs in every run

Status: superseded by the [Approvals and trust area doc](../../areas/approvals-and-trust.md)

Partly superseded: [0093](../0093-bounded-read-adds-no-source.md) removes the first known limit: a bounded read no longer makes its Connection a source. [0096](../0096-reviewed-profile-marks-time-arguments.md) adds the profile mark of the rejected option for date arguments and removes the Google Calendar limit for `list_events`.

Date: 2026-12-01

Issue [#455](https://github.com/kacperborowieckb/billy/issues/455), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). The repository owner agreed the rule in the design of #451. This record extends [0040](0040-source-connections.md) and [0048](0048-reviewed-profile-data-files.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0040](0040-source-connections.md), "The gate rule": in an `untrusted` Turn, a call that sends data to a destination that is not a source asks the Owner also for `read`, and a Turn that cannot ask denies it. A read that sends only Bounded values now runs.
- [0040](0040-source-connections.md), "What follows", "Content with no Connection": each MCP call asks, and a Side Session denies each one. The same exception applies.
- [0040](0040-source-connections.md), "What follows", "Side Sessions": a Brief that reads one Connection can no longer read a second one. It can with a bounded read.

## Facts that the decision uses

- The source rule stops data that goes out inside the arguments of a call. A value of a fixed type carries little data ([FIDES](https://arxiv.org/abs/2505.23643), cited by #451).
- One forwarded Note in reach made the Brief lose each service that it had not read before, also for a read of today.
- A pin covers the description and the input schema of a tool (0048). So code can read the declared type of each argument from a definition that the Operator reviewed.
- The tool list of the Google Calendar server of 2026-12-01 declares `startTime` and `endTime` of `list_events` and `suggest_time` as plain strings, with no `format`.

## Decision

- An MCP call of the class `read` runs in every run when each of its arguments is a Bounded value. This holds in an `untrusted` Owner message Turn and Side Session, and to a Connection that is not a source. It makes no Pending Approval.
- Code decides this from the Pinned Tool Definition. A tool with no pin, and a definition that differs from its pin, has no bounded read. A call with no argument sends only Bounded values.
- An argument is bounded when its name is a property of the input schema and its value fits one of these declarations of that property:
  - `enum` or `const`: the value is one of the listed texts, numbers, booleans, or `null`;
  - `type` `boolean`, `number`, or `integer`;
  - `type` `string` with the `format` `date`, `date-time`, or `time`. Code checks the value against its own pattern: four digits of a year, real ranges, a day that its month has, at most three digits of a fraction of a second, and an optional offset.
- A string argument is also bounded when the Reviewed Profile lists it in `idArguments` of the tool, the property has the `type` `string`, and the value is an id that code read from a result of the same Connection. Only a tool with a pin can list `idArguments`.
- Every other declaration is not bounded: a plain string, another format, an array, an object, a `$ref`, a combined schema (`allOf`, `anyOf`, `oneOf`, `not`, `if`), also next to a type and a format, and a list of types. An argument that the schema does not declare is not bounded.
- **Ids that code read.** The ids of a result are those that `resultIds` of the profile gives, with their declared shape, when the call ran with the class `read` and the service reported no error. The Personal Agent keeps the newest 1,000 of each Connection in the table `mcp_read_ids`, because an id that was read in the same run already makes its Connection a source, so only an id of an earlier run changes a decision. A removal of the Connection deletes its ids, and a call that ends after the removal keeps none.
- The result of a bounded read is Untrusted Content as each MCP result. The Connection becomes a source, and the run `untrusted`.
- Every other rule of 0040 stays: for a read with another argument, for a tool with no pin, for each call that is not `read`, and for Web Search.
- The `untapped_call` Operator metric data point of a call that runs only because of this rule ([#292](https://github.com/kacperborowieckb/billy/issues/292)) has the path `bounded_read`. As each such point, it holds the Owner Id, the Event id, the catalog id, the MCP tool, and the Risk Class, with no argument and no result, and only a call that finished with success has one.

## Why

Code decides, as in 0040. The arguments that this rule lets out cannot hold a sentence, and the Operator reviewed the definition that declares them. The result does not raise the trust of the run: it stays `untrusted`. It does make the Connection a source, as #451 asks, so a later call to that Connection follows its Risk Class (see Known limits).

A format is checked by code and not only by the schema validator, because the value is what leaves Billy.

## Known limits

- A bounded read opens its Connection for the rest of the run. By 0040, a later call to a source follows its Risk Class, so a `read` with a text argument then runs with no tap, also in a Side Session. Before this record, such a run could not reach that Connection at all. An instruction in outside text can ask for a bounded read first and a text read after it. The data goes to a Connection of the Owner only, and a write keeps the rules of its Risk Class. #451 leaves the weak side of the source rule as it is. The repository owner accepted this limit on 2026-12-01, and [#478](https://github.com/kacperborowieckb/billy/issues/478) tracks the work that removes it.
- A Bounded value still carries some bits. A number, a time, a choice between ids, the set of arguments that a call has, and the number of calls can encode data for the server that gets them. A model that obeys injected text can use this, slowly, toward a Connection of the Owner.
- The Google Calendar server declares no date format. So a read of its events with a start or an end time is not bounded, and follows 0040. A read with no argument, or with `pageSize` only, is bounded. It lists the next events. The repository owner accepted this limit on 2026-12-01, and [#477](https://github.com/kacperborowieckb/billy/issues/477) tracks a mark with which the Operator names such an argument.
- No reviewed profile lists `idArguments` yet. So no production call is bounded by an id.
- An id counts only while it is one of the newest 1,000 of its Connection, and only when the profile declares `resultIds` for the read that gave it. Only the first 50 ids of one result count.
- The rule trusts the pinned input schema. A server can accept more than it declares.
- The tests use a fake server and a scripted model. No real model and no real server ran a bounded read.

## Rejected options

- **Accept each string that looks like a date.** The decision then comes from the value, not from the reviewed definition.
- **Let the Operator mark a plain string as a date in the Reviewed Profile.** It would cover the Google Calendar server. #451 gives the profile a mark only for ids, so it is not part of this record. See #477.
- **Accept arrays of enum values.** A list of any length and order can hold a text.
- **Read the ids from the Conversation.** An id there comes with its source, so the rule would never apply, and a Side Session that sent nothing keeps no row.

## Revisit if

- #477 adds a profile mark for date arguments, or #478 changes which Connections a bounded read opens.
- Owner-added servers ([#252](https://github.com/kacperborowieckb/billy/issues/252)) come. Their definitions have no pin.
- An attack uses Bounded values to send data out.
- [#462](https://github.com/kacperborowieckb/billy/issues/462) uses the same check for the stored form.

## Rollback

A version before this decision does not read the table `mcp_read_ids` and does not know the profile key `idArguments`. It refuses a profile that has the key, so remove the key from each profile before a rollback. No reviewed profile has the key today. Leave the table and the migration record, so that a later upgrade can use them. The earlier version does not delete ids when the Owner removes a Connection. So before a rollback, remove each MCP Connection on this version, which deletes its ids. When you cannot, add no `idArguments` to a profile after the upgrade until a new migration has emptied the table.
