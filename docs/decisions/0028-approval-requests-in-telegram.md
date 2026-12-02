# 0028: Approval requests in Telegram

Status: accepted

Date: 2026-11-21

Ticket [#147](https://github.com/kacperborowieckb/billy/issues/147) of spec [#139](https://github.com/kacperborowieckb/billy/issues/139). It builds on [0027](0027-actions-and-approval.md) and adds rules that 0027 does not give. All rules of 0027 stay in force.

## Decision

- **The exception of `capture_note`.** A tool declares the exception to Approval in an `untrusted` Turn with a check of its decoded input (`marksItsWorkUntrusted`). So the gate has no tool names. A tool may declare it only for an input whose every write is a new item that code marks `untrusted`. `capture_note` declares it only when the call links no existing Note: a link changes the existing Note too, so a `capture_note` call with `linkedNoteIds` needs Approval.
- **Approval messages.** The Delivery of a Turn with drafts sends the model's reply text first. Then it sends the Approval rows in Approval messages that have only the summaries and the Approve and Reject buttons. One Approval message holds as many rows as fit in the Telegram text limit (4,096 UTF-16 code units), and the numbering of the rows continues across the messages. Each Pending Approval stores the Channel message id of the Approval message that shows its row, so the later tickets can edit that message alone.
- **Summary length.** Code never cuts a summary. A call whose summary is longer than 3,500 UTF-16 code units gets no Pending Approval, and the model gets a refusal, so one row always fits in one message.
- **Quotes.** Code quotes each text in a summary as a JSON string. A quote or a line break in a text, for example in forwarded content, cannot end its quote and make a summary say something else.
- **Opening drafts.** After the send, code makes `pending` only the drafts that the sent Approval messages show. Another draft of the same Turn Event, for example from an answer that a Restart dropped, stays `draft`. When Telegram refuses a later Approval message, the Delivery is `SendFailed`, and code opens no draft. Decision 0027 says that a failed send deletes the drafts; ticket [#145](https://github.com/kacperborowieckb/billy/issues/145) does that and settles the buttons that the Owner already sees.
- **Summaries.** A summary writes the frozen input in plain words. It names the Notes and the Schedules of the call by their stored text when code can read them, and by their id when it cannot. The summary of `capture_note` shows the text that the call keeps: for a forwarded message, the forwarded text, not the model text.
- **A press is answered at once ([#499](https://github.com/kacperborowieckb/billy/issues/499)).** A press is an `ApprovalAnswered` Event, and the Turn handles it, so a press during a long Turn waited for the end of that Turn with no sign. Now, when a Turn runs, the Personal Agent answers the press at once when it stores the Event, with the notice of a closed Approval (expired, withdrawn, already answered) when it is closed, else "Got it, working on it". The Personal Agent remembers the press id (in memory), and the later handling of the Event does not answer it again. The Approval still runs in a later Turn, so the order rules of Turns stay. A press while no Turn runs is answered by the Turn, as before. A Turn that runs long is not shortened by this change. The 99 second Turn of the live test (2026-12-02, "undo that event") was not traced: the log shows only that it started and ended, so its steps are unknown. The `runTurn` job is a scheduled callback of the Agents SDK, and a long one starves the other jobs of the object, but a press is an RPC call and not a job, so the acknowledgement does not wait for it. Detaching `runTurn` would break the order rules of Turns (one Turn at a time, the Approval run after the Turn), so this record does not detach it.

## Why

The decision 0027 gives one Delivery with one row for each draft, but does not say how the rows fit the Telegram limit. A cut summary would hide part of a call. Several Approval messages keep every summary whole. A link from a new untrusted Note changes an existing Note, so the exception of 0027 cannot cover it. Forwarded text is Untrusted Content, so it must not be able to change what a summary says.

A summary does not repeat every check of its tool. When the Owner approves a call that the tool then refuses, the Approval message shows "Approved, but it failed" with the reason (#144), and the answer Turn of [#242](https://github.com/kacperborowieckb/billy/issues/242) gets the same reason and tells the Owner that it failed. Issue [#164](https://github.com/kacperborowieckb/billy/issues/164) tracks summaries that do not match the execution in narrow cases.

## Revisit if

- The Channel is not Telegram, or Telegram changes its text limit.
- A tool other than `capture_note` needs the exception.
- Owners approve calls that then fail often enough to need checks before a draft (#164).
