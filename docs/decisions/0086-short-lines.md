# 0086: A call to a Connection has a Short line for the Owner

Status: accepted

Date: 2026-12-03

Issue [#510](https://github.com/kacperborowieckb/billy/issues/510), part of [#504](https://github.com/kacperborowieckb/billy/issues/504). The number 0083 is taken by an archived record, so this record takes the next free number. The header rules of [#513](https://github.com/kacperborowieckb/billy/issues/513) are in the section "One header for each Connection" below.

## Decision

- **A short form in the Reviewed Profile.** A tool can have `shortSummary`, a short form of its `summary` template. It uses the same placeholders and `[...]` parts. A tool with no short form keeps the line of today.
- **Code builds the Short line.** The **Short line** is the line that code builds from the short form and the frozen input. It starts with the display name of the Connection. Only the fixed words are shorter than in the long line. Each value that the long line shows stays.
- **The catalog check.** It refuses a short form that leaves out an argument path that the summary template shows, a short form with no summary template, and a time mark in a summary template. A short form can show more than the long line, for example the time zone of a time.
- **Time marks.** A placeholder of a short form can mark an argument as a time (`{time:startTime}`) or two arguments as a time range (`{range:startTime-endTime}`). Each can name the argument that holds the time zone after `@` (`{range:startTime-endTime@timeZone}`). It is one mark for both uses. [#477](https://github.com/kacperborowieckb/billy/issues/477) can use it for the bounded read, and this record does not deliver #477.
- **Local times.** Code shows a time as a weekday, a day, a month, and a 24-hour time, for example `Thu 3 Dec 08:00-10:00`. A time with an offset is shown in the time zone of the Owner. A time with no offset, and no named zone, is shown as the input has it. A time zone that the call names and that is not the zone of the Owner is shown after the time, and the time stays in that zone. A zone that code does not know is shown in quotes. When the Owner has no known time zone, a time with an offset is shown with its offset. A text that is not a time is shown in quotes as the long line shows it. A range inside one day shows the day once.
- **Stored in its own column.** The Short line is stored in `pending_approvals.short_line` and in each action of a Proposal (`shortLine`). It holds no server text, so a Channel can cut it, and the answered state shows it.
- **The Owner Summary uses the short form.** For a call with a read, code builds the Owner Summary from the short form, with the name that it read in place of the id. A failed read shows the id. The model still gets no text of the read.
- **Where it shows.** The Approval message of the gate, the action lines of a Proposal, and their state after a run show the Short line (or the Owner Summary, when the call has one). The Channel shortens the Short line of an answered Approval when it must.
- **Where it does not show.** The model, the Turn Context Block, the Conversation, the Summary, the Write-back, the Journal, and the Details file keep the summary of today. The Server Question header keeps the line of today.
- **The Google Calendar profile.** `create_event`, `update_event`, `delete_event`, and `respond_to_event` have short forms. The time zone argument `timeZone` is from the documentation of the tool and is not checked against the real server.

## One header for each Connection

Issue [#513](https://github.com/kacperborowieckb/billy/issues/513), part of #504. The issue names this record as 0083. Its number is 0086.

- **Where.** In a Batch ([0087](0087-batch-one-approval-for-the-waiting-calls-of-one-run.md)) and in the action lines of each Choice of a Proposal, code puts the calls to one Connection together under one header: the display name of the Connection from the MCP Catalog. Two Connections give two headers. A line under a header does not start with the name of the Connection. Each line keeps its number, and the numbers run across headers.
- **One call.** A Connection with one call in the message part keeps one line that starts with its name, and has no header. A call of a local tool keeps its line of today, with no header.
- **Order.** Code orders the calls so that the calls to one Connection stand together, in the order of the first call to each Connection. The order of the model stays inside one Connection, and a call of a local tool keeps its place between the groups. The order is the stored order, so the numbers, the run, and the answers have it. Code orders the drafts of the gate before it cuts them into Batches of at most 10 calls, and it orders the actions of each Choice before it stores them. A Batch or a Proposal from before this record keeps its stored order, and code shows a header only for calls of one Connection that stand next to each other.
- **One date.** When every line with a time under a header has the same local date, the header shows the date once (`Google Calendar · Thu 3 Dec`) and the lines show only the times. Otherwise each line shows its date, and the header shows the name only. Code reads the dates from the times that it wrote itself, and never from a text in quotes, which is text from a service. A line with a date and no time, a time with a zone label, and a time range over two days stop the date from moving to the header.
- **Owner Summary.** Under a header that names the Connection, a line with a name from an Owner Summary does not repeat the words `(name from Google Calendar)` or `(name and time from Google Calendar)`. A line with no header keeps them. The name from the service stays in quotes.
- **After a run.** Each line under a header starts with its state, and the header stays.
- **Size.** The largest message, with 10 calls to two Connections, fits the text limit of the Channel. A header replaces the name that each line of its group lost, and the count of 3,500 code units for the lines is that of the lines with the name, so the count stays safe. Code never hides or cuts a call.
- **What stays.** The stored Short line, the Owner Summary, and the summary have the same text as before. The model, the Conversation, the Summary, and the Journal get the summary of today. The Details file is unchanged.
- **The Connection name.** Code reads the name of the Connection from the start of the line of a call to a Connection (the text before the first colon and space), which code wrote from the catalog. The catalog check refuses a display name with a colon and a space, so that this mark of the end of the name is safe.

## Supersedes

- [0049](archive/0049-owner-summary-from-service-reads.md): "When the Channel must shorten the line of an answered Approval, it shortens the summary, not the Owner Summary". It now shortens the Short line when the call has one, else the summary. The Owner Summary of a call with a short form is built from the short form.
- [0057](archive/0057-calendar-approval-lines-name-the-event.md): the words of the calendar lines in the Approval message (`delete event`, `on calendar`, `invites`, `notifications`, `from ... to ...`). The summary templates of 0057 stay for every path to the model. The `Name` read and its rules stay.

## Why

An Owner reads the Approval line to decide a tap. `create event "Gym" from "2026-12-03T08:00:00" to "2026-12-03T10:00:00"` has words and a format that the Owner does not need. The model needs the exact arguments, so the long line stays for the model. A separate stored line keeps the rule of 0036 by structure: the Short line holds no server text, and only the Owner Summary does.

## Rejected options

- **Replace the summary template.** The model and the Conversation would get a line with local times that depend on the zone setting at draft time.
- **Build the Short line when a Channel shows it.** The Channel has no catalog and no time zone of the Owner.
- **Reuse `owner_summary` for the Short line.** A Channel cuts the Owner Summary never, because a cut can remove the quotes and the mark of server text. The Short line holds no server text and can be cut.

## Known limits

- The time that a `Name` read shows (`Thu 3 Dec 10:00 +01:00`) is not converted to the time zone of the Owner. It is the wall clock of the event start with its offset, as [0079](archive/0079-live-test-fixes-499.md) set.
- The Short line has no year, and it keeps the seconds of a time only when they are not zero.
- The header and its date use the text that code wrote. A time that a call shows inside a text from a service is never read as a date.

## Revisit if

- An Owner taps an Approval whose Short line hid a value that mattered. Compare the Short line with the summary of that call.
- A second profile needs a time mark that this record does not cover, for example a time zone that is not in an argument of the call, or a recurring time.
- The real Google Calendar server names its time zone argument differently, or the `get_event` read time is shown in the zone of the Owner ([#477](https://github.com/kacperborowieckb/billy/issues/477)).
