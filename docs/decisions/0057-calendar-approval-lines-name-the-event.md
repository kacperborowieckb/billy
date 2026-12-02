# 0057: The Approval line of a calendar change names the event

Status: accepted

Date: 2026-11-30

Issue [#395](https://github.com/kacperborowieckb/billy/issues/395), part of [#392](https://github.com/kacperborowieckb/billy/issues/392). The repository owner decided on 2026-11-30 that code reads the name of a Google Calendar event before it asks. This record extends [0049](0049-owner-summary-from-service-reads.md). It meets the first "Revisit if" condition of that record that names another server and another shape of read. It supersedes no rule: every rule of 0049 stays in force, also for these calls.

## Facts that the decision uses

- The Approval line of a calendar change showed an event id. The Owner cannot tell from an id which event the button changes.
- The tool list of the Calendar MCP server, read with no sign-in on 2026-11-29 for [#317](https://github.com/kacperborowieckb/billy/issues/317), gives `get_event` the arguments `eventId` and the optional `calendarId`, and puts the title of the event in the top level field `summary` of its output schema. No real reply was recorded.
- With no `calendarId`, the server uses the primary calendar.
- Another person can write the title of an event, for example in an invitation. It is Untrusted Content.

## Decision

- An `approvalRead` has a third shape, `Name`. It names the read tool, the arguments that the read needs, the arguments that code passes only when the call has them, the field of the reply that holds the name, and the fixed noun of the line. The shape is data. Code has nothing that is only for Google Calendar.
- The Google Calendar profile names it for `update_event`, `delete_event`, and `respond_to_event`. The read is `get_event` with the `eventId` of the call, and with its `calendarId` when the call has one. The profile gives `get_event` the class `read`, which the catalog check of 0049 requires.
- The Owner Summary keeps the whole code summary, so the line still shows what changes. It then adds the name: `Google Calendar: delete event "abc". The event is "Dentist" (name from Google Calendar)`. The name is quoted, cleaned, and cut as 0049 says.
- **No id when the name is read (#499).** The `Name` shape also names the `targetArgument` (for the calendar, `eventId`) and an optional `whenField` (`start`). When the read gives a name, the line shows the target as the quoted name and the local start time of the event, in place of the id, and ends with `(name and time from Google Calendar)`, or `(name from ...)` when the reply has no start: `Google Calendar: delete event "Dentist, Thu 3 Dec 10:00", notifications: "NONE" (name and time from Google Calendar)`. The time is the wall clock of the event's own start, not converted. The name is cut at 40 characters so that name and time fit the 60-character value limit of 0049. When the read fails, the line keeps the id with `(code could not read the event name)`. The stored Pending Approval summary and Details keep the id. This changes, in place as #451 asks, the form `delete event "<id>". The event is "<name>" (name from ...)` that this record first decided.
- A refused read, an error, a time limit, a reply that is not as expected, and an unexpected failure give the code summary with `(code could not read the event name)`. The call still asks.
- `delete_event` and `respond_to_event` get summary templates, so their line always holds the event id. The generic line shows only the first two scalar arguments, which can leave out the id. The line of a response also shows the comment that the call sends.
- The read follows every other rule of 0049: a pinned read tool that the server marks read only, only when the gate would let this Turn send data to the Connection with no question, one time limit, one `McpToolCalled` Journal Entry, no change of the Trust Level, and no new Source Connection. The model gets no text of the read.
- A Proposal of a Side Session run and an Approval of a direct call use the same draft, so both name the event. A later way to draft a Pending Approval for these calls gets the name from the same tool.

## Why

The line must say what the tap does. A name from a template of the model could name another event, so code reads it. The name comes after the code summary and does not replace it, because a calendar change also has new values that the Owner must see.

## Rest risk

A title can mislead. The quotes and the mark show it as server text, as in 0049.

## Known limits

- No real Calendar server ran the read. The tests and the control CLI use a fake server. When the real reply differs, the line says that code could not read.
- An event with no title shows as a name that code could not read.
- The line shows the start time of the event, but two events with the same title and time look the same. Details has the ids.
- The line does not say whether an id means one event of a series or the whole series.
- In an `untrusted` Turn that read nothing from Google Calendar, code reads nothing, so the line shows no name.
- A Server Question that follows an Approve shows the code summary with no name ([0050](0050-server-questions.md)).
- The title can change between the read and the press.

## Rejected options

- **Replace the event id in the template with the name.** The name is then in the summary that the model gets.
- **A line with only the name, as for a Notion delete.** It hides the new start time, the guests, and the response.
- **Read the primary calendar when the call names another calendar and the read fails.** It can name another event.

## Revisit if

- A real line says that code could not read the event name.
- The Owner approved a change of the wrong event, because two events have the same name.

## Rollback

A revert removes the behavior. Stored Owner Summaries stay readable.
