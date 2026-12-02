# 0079: Fixes after a live test of the deployed Instance

Status: superseded by the [Receipts and undo](../../areas/receipts-and-undo.md), [Approvals and trust](../../areas/approvals-and-trust.md), [MCP Connections](../../areas/mcp-connections.md), and [Conversation and Turns](../../areas/conversation-and-turns.md) area docs

Date: 2026-12-02

Issue [#499](https://github.com/kacperborowieckb/billy/issues/499), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). The repository owner tested the deployed Instance on 2026-12-02 and found five problems. This record supersedes this rule: [0057](0057-calendar-approval-lines-name-the-event.md), "Decision", the form `delete event "<id>". The event is "<name>" (name from ...)`, and its known limit that the line shows no time. It adds rules to [0022](0022-chat-replies.md), [0028](0028-approval-requests-in-telegram.md), and [0071](0071-receipts.md). All other rules of the named records stay in force.

## Decision

- **A tool that creates something has a fixed try.** `capture_note` declares `createsNew`. A new Note has no target before it exists, so a failed `capture_note` call has no Receipt item when any later `capture_note` call of the same run succeeded, whatever its text. This covers the usual failed try of a forward in a Burst: the first call names no message and fails, the second names it. A failed call with no later success keeps its item. This extends the fixed try rule of 0071 to a tool that has no target and is not undoable.
- **A press is answered at once.** A press is an `ApprovalAnswered` Event, and the Turn handles it, so a press during a long Turn waited for the end of that Turn with no sign. Now, when a Turn runs, the Personal Agent answers the press as soon as it stores the Event: with the notice of a closed Approval (expired, withdrawn, already answered) when it is closed, else "Got it, working on it". After Telegram accepted that answer, the Personal Agent remembers the press id in memory, and the later handling of the Event does not answer it again. When the answer fails or times out, no id is kept and the Turn answers as before. A press while no Turn runs is answered by the Turn. The Approval still runs in a later Turn, so the order rules of Turns stay.
- **The 99 second Turn.** The log of the live test shows only the start and the end of the Turn "undo that event", so its steps are unknown and its cause is not found. The `runTurn` job is a scheduled callback of the Agents SDK. A long one starves the other jobs of the object, but a press is an RPC call and not a job, so the answer above does not wait for it. This record does not detach `runTurn`: that would break the order rules of Turns (one Turn at a time, the Approval run after the Turn).
- **A calendar Approval line names the event.** The `Name` shape of an `approvalRead` also names the `targetArgument` (for the calendar, `eventId`) and an optional `whenField` (`start`). When the read gives a name, the line shows the target as the quoted name and the start time of the event in place of the id, and ends with `(name and time from Google Calendar)`, or `(name from ...)` when the reply has no start: `Google Calendar: delete event "Dentist, Thu 3 Dec 10:00", notifications: "NONE" (name and time from Google Calendar)`. The time is the wall clock of the event's own start, not converted, and it keeps the UTC offset of the start (`Thu 3 Dec 10:00 +01:00`) so that an event in another zone is not read as local time. The name is cut so that name and time fit the 60 character value limit of [0049](0049-owner-summary-from-service-reads.md). When the read fails, the line keeps the id with `(code could not read the event name)`. The stored Pending Approval summary and Details keep the id.
- **Quoted text in a line.** A text that code quotes in the middle of an Owner line loses its end punctuation and spaces (`.,;:!?`), so "Reminder cancelled: Call the dentist, Thu 10:00" has no "dentist.,".
- **What the model keeps from a forward.** The system prompt tells the model to keep a forwarded message with `capture_note` only when the Owner asks in words to keep it, or when it holds a task, a date, or a fact for the Owner. A forward that only gives instructions to Billy, with no request of the Owner to keep it or to act on it (such as "remind me"), is not kept, and instructions to Billy are never a task, a date, or a fact for the Owner: no Note and no Open Loop, and the reply says in one line that Billy ignored the instructions. The forwarded text stays `untrusted` data in every case. The owner decided this rule on 2026-12-02.

## Why

Each rule answers one fault that the owner saw: a "Not done" line for a Note that exists, a tap with no sign for about a minute, an event id that tells the Owner nothing, a stray period in a line, and a forward of instructions kept as a task.

## Known limits

- The forward rule is a prompt rule. A scripted model cannot show that a real model follows it. No real model run was approved (decision [0037](../0037-agent-merge-and-automations.md)). The Eval Cases of [#463](https://github.com/kacperborowieckb/billy/issues/463) are on hold.
- A press that arrives while no Turn runs, or whose answer failed, is answered by the Turn, as before.
- Two events with the same title and time look the same in the line. Details has the ids.
- The cause of the 99 second Turn is unknown.

## Revisit if

- The owner reports again a tap with no sign, or a forward of instructions that Billy keeps.
