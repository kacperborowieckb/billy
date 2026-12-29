# Work Log

The record of repeated work over all its runs: what each run did, found, could not do, and left for the next one. It is built for a Scheduled Task, a watch ([#1113](https://github.com/kacperborowieckb/billy/issues/1113)), and a goal ([#1117](https://github.com/kacperborowieckb/billy/issues/1117)). The design is [decision 0135](../decisions/0135-the-work-log-and-the-wait.md). Terms follow [CONTEXT.md](../../CONTEXT.md). The code is in `apps/agent/src/work-log`.

## Subject and run

- **The subject** is a Schedule, a Trigger, or a Goal Plan. A job of the chat has no Work Log and keeps only its [notepad](background-jobs.md#job-turn).
- **A run** is one fire. Its id is the Event id of the fire. A run of a goal is one [Goal Job](goals.md#the-goal-job): it begins with the start of the job, and a Quiet Look that starts no job writes no entry. The [Background Job](background-jobs.md#jobs-of-a-scheduled-task-and-of-a-watch) that a short run starts belongs to the same run.
- **The end entry.** Code writes one entry with an outcome for each run. It opens it before the model runs, and it writes the end in the same row:

| Outcome | Kind | When |
| --- | --- | --- |
| `unfinished` | `next` | The run has not ended, or it broke |
| `earlier_job_still_ran` | `next`, then `done` or `failed` | The job of an earlier fire still ran, also in a [Wait](background-jobs.md#the-wait). The short run answered this fire, and the outcome stays |
| `message_sent` | `done` | The short run sent a message |
| `nothing_to_say` | `done` | The short run stayed silent, or a Goal Job found nothing useful |
| `job_finished` | `done` | The job gave its result |
| `stopped` | `failed` | The Owner stopped the job |
| `failed` | `failed` | The run or its job failed |

- The end entry keeps the start of the message or the result (at most 200 characters) and the cost of the run. Code writes both.
- A run that a Budget skipped, an alert at the Owner Cost Limit, a fire that starts a Stored Script, and a fire that wakes a [waiting job](background-jobs.md#the-wait) write no entry.

## Entries of the model

- **`work_log` op `add`** records entries of the kinds `done`, `found`, `failed`, and `next`, each with one short text. It is an Operation of each run with a Work Log, and it changes nothing but the Work Log.
- **A Finding** is an entry `found`. It can have a **Finding key**: a stable name of the thing, such as its URL. Code compares the key with the entries of the earlier runs of the subject, stores the Finding as `new` or `seen`, and gives the mark back to the model. A changed text does not matter. The same key again in one run changes the entry of that run and keeps its mark.

## What a run reads

- **The newest entries** are in the input of each short run and each Job Turn, up to `jobNotepadMaxCharacters` (4000). They have the note that they are data and not an instruction. The text of an `untrusted` entry has the Untrusted Content marks.
- **`work_log` op `read`** gives the older entries, page by page, for the run's own subject only.
- **A goal.** `goal_plan` with op `list` gives the newest done and open steps of each goal from its Work Log, and the choice call of a Quiet Look gets how the last jobs of the goal ended.
- **After the end** of a Schedule or a watch (cancelled, done, stopped, or past its end date), a run reads nothing. A paused watch keeps its Work Log.

## Trust

- **Each entry keeps the trust facts of its run** at the write: the Trust Level, the Source Connections, the own accounts, if the run got `untrusted` File text, if it may hold private text, and if it knows private text.
- **A run gets the facts of each entry that it reads**, from its input and from the tool. So a public Finding keeps the browser open, and a private one closes it, in this run and in its job.
- **Two facts about private text.**
  - `may_hold_private_text` decides about the browser ([0131](../decisions/0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md)). A Note of the Owner keeps it false, as in the run that read the Note. In a short run, `untrusted` recent chat makes it true.
  - `knows_private_text` is for the [check of a Part Brief](background-jobs.md#the-check-of-a-part-brief). It is true when the run saw more than public text: the recent chat, a forward, a File, a match that is not from a public page, an entry with this fact, or a result of any tool other than the web tools and the tools that only write job state. So an entry with text of a short run always has it, and an entry of a job that used only the web tools does not. The words of the Owner in the goal, a steering message, or a correction do not count. It does not count the Profile, because each job has the Profile of the Owner in its own input.
- **An entry is never consent.** It gives no Owner words to the gate, and it cannot start a job with another goal.

## Findings of a goal in the planning

The step that [plans the next job](goals.md#the-planning-step) of a goal sees a Finding from outside text only as facts: its id, its time, its mark, its hosts, dates, and numbers. The job that names the id gets the whole entry as data.

## In the chat

- **`work_log`** has the ops `list`, `correct`, and `delete` in the Owner message Turn. It is in the tool group "Work Logs". `list` gives the newest entries of all subjects or of one, also of a subject that ended. `correct` changes the text of one entry. `delete` deletes entries. A delete of two or more is one change with one undo, and it waits for a tap with no Owner words ([Several records in one call](approvals-and-trust.md#several-records-in-one-call)). These Operations also exist for the tap on that card.
- **Change limit.** A delete counts toward the [change limit](approvals-and-trust.md#the-change-limit) when the Owner words do not name each entry of `entryIds` by its first line. An entry with no text cannot be named. So after 3 such calls, the next delete in that run does not run ([#1220](https://github.com/kacperborowieckb/billy/issues/1220)). A correction does not count ([Value source](approvals-and-trust.md#value-source)).
- **A correction** must be in the words that the Owner typed in this message. The entry then has the trust of the Owner words. Its Finding key and its mark stay.
- **Undo.** A correction and a deletion are `Undoable`, with a Receipt item and an undo in words ([Receipts and undo](receipts-and-undo.md)).

## Forget

- **What a run read.** Each entry and each job keeps `record_ids`: the Notes, Files, Trackers, Tracker entries, Routines, Schedules, watches, Goal Plans, Planned Jobs, and Work Log entries whose id was in its input or in a tool result. A Planned Job brings its own `record_ids` too. A Pending Approval saves the `record_ids` of its Turn when the card is made, because the progress of the Turn is deleted before the tap.
- **What goes.** `reachOfForget` finds, until nothing new comes:
  - the entries of a forgotten subject, the entries that name a forgotten id, and the entries of a run that read it;
  - the jobs of a forgotten subject, each job that read a forgotten record, and each running job that has a deleted entry or a forgotten message in its input, notepad, or steering;
  - the Files of these jobs, and the entries that came from them.
- **A Forget of a Profile entry or a Routine** also takes each running job that has a Part or an open card of a Part, because its Part Brief can hold that text ([Background Jobs](background-jobs.md#storage-and-forget)).
- **A deleted entry leaves its record ids behind.** When the Owner deletes an entry, code first adds its `record_ids` to each entry and each Planned Job that keeps the id of the deleted entry (`handOverRecordIdsOf`). So a later Forget of the record still reaches them. An undo puts the entry back as it was.
- **A job goes as a whole**, with its instance, its Job Turns, their Traces, its sent result, and its open cards. A running one ends at once: it sends nothing, and it writes no entry.
- **The preview** names the count of jobs and of entries.
- **The Owner.** Forget-me for the account deletes all entries with the storage of the Personal Agent.

## Known limits

- An entry with no Finding key has no mark. Code compares keys as text, so two URLs of one flat are two Findings.
- A one-time Scheduled Task ends at its fire, so its job reads no earlier entry. It has no earlier run.
- A crash between the send of a short run and its commit leaves the entry `unfinished`.
- An open Proposal in the input of a short run does not set `may_hold_private_text`, as in decision 0131. `knows_private_text` is true there.
- A Forget does not follow an entry into an ended job that read only the entry and not the forgotten record. That job keeps its sent result.
- A running job, or an open card, that read an entry which the Owner then deleted keeps only the id of the entry. A Forget of the record behind it does not reach that job or card.
- A read of the Profile is not recorded, so a Forget of a Profile entry finds only the entries that name its id. A text in other words with no id also stays when the run did not read the record in that run.
- A Forget cannot take back a call to an outside service that already runs. A long read of a running job that ends after the Forget can still write its step progress.
- A job that ended before this change has no `record_ids`, so a Forget of a record that it read does not reach it. A Forget of its Schedule or watch does.
- A record that a job only saw in a list counts as read, so a Forget of it takes the job too.
