# 0135: The Work Log and the Wait

Status: accepted

Date: 2026-12-23

Issues [#1113](https://github.com/kacperborowieckb/billy/issues/1113) for the Work Log and [#1114](https://github.com/kacperborowieckb/billy/issues/1114) for the Wait, spec [#1108](https://github.com/kacperborowieckb/billy/issues/1108), sections 3, 4, and 9. The repository owner approved the scope of the spec on 2026-12-23. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

Section 1 and section 2 are built for a Scheduled Task and a watch (#1113). Section 3, the Wait, is built for each job (#1114). [0136](0136-a-goal-uses-the-normal-job.md) adds the Work Log of a Goal Plan and the Wait at a Budget. [Work Log](../areas/work-log.md) and [Background Jobs](../areas/background-jobs.md#the-wait) say what is built.

## Decision

### 1. One Work Log for each subject

- **A subject** is a Scheduled Task, a watch, or a Goal Plan. A job of the chat has no subject and keeps only its notepad.
- **Entries are typed**: `done`, `found`, `failed`, and `next`. Code writes the facts: the run, the job, the time, the outcome, and the cost. The model writes only one short text.
- **One run, one end entry** (chosen in this record). A run is one fire of the subject. The short run and the job that it starts are the same run. Code opens the end entry before the model runs, so a run that breaks is in the Work Log too.
- **Code says what is new.** A Finding can have a Finding key. Code compares it with the keys of the earlier runs of the subject and marks the Finding as `new` or `seen`. The text does not count, so a new price is not a new flat.
- **Each entry keeps the trust facts of the run that wrote it**: the Trust Level, the Source Connections, the own accounts, if it may hold private text, and if it knows private text. A run that reads an entry gets these facts, as from the source itself.
- **Two facts about private text** (chosen in this record). "May hold private text" decides about the browser, as in [0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md), and a Note of the Owner does not set it. "Knows private text" is true after any text that is not public: a Note, a File, an own account, the chat. The check of a Part Brief needs the second one.
- **A run gets the newest entries** inside the size limit of the job notepad, and it reads the older ones with a tool. No entry goes away by age.
- **The text of an entry is data.** It is never an order, a goal, or a Standing Instruction.
- **The Owner can list, correct, and delete entries in the chat.** A correction is in the words of the Owner and has their trust. A correction and a deletion run with no card and have an Undo (chosen in this record).
- **After the end of a subject, no run reads its Work Log.** The Owner can still read it until a Forget (chosen in this record).

### 2. A Forget reaches the entries and the jobs that read a record

- **A run records the ids of the records that it read.** Each entry and each job keeps this list.
- **A Forget of a record deletes** the entries that name it or that a run wrote after it read it, and the entries that came from those entries.
- **A job that read the record goes away as a whole**: its Workflow instance, notepad, Job Turns, Traces, Files, and its sent result (chosen in this record). A notepad is one text of a model, so code cannot cut one fact out of it. A running job that has such an entry in its input stops too.
- **The Forget preview names** the count of jobs and of Work Log entries.

### 3. The Wait

- **A Job Turn can end with a Wait**: a date, or a fire of an active Trigger with a latest date. Each Wait has a latest date. A new watch for a Wait needs its card.
- **The checkpoint in the Personal Agent is enough to go on**: the goal, the notepad, the trust facts, the use of the limits, and the Wait. The job continues also when its Workflow instance is gone, or when another version of the code runs.
- **A waiting job uses no compute, no job time, and none of the places of running jobs.** It counts toward the limit of active agent Schedules (`maxActiveAgentSchedules`). A job that waits for a tap or for "Keep going" keeps its place.
- **Stop, steering, a Forget, the end of the subject, and the pause work at once** on a waiting job. A steering message wakes it.
- **At the wake, code checks first**: the consent, the pause, the limits, and that the subject is still active. Only then a model runs. The job knows if the date or the fire ended its Wait.
- **A job that waits still runs for its subject.** A new fire starts no second job, and the Work Log records the fire.
- **The Workflow instance ends at the start of a Wait** (chosen in this record). The alarm of the Personal Agent wakes the job, and code starts a new instance at the next step. The job row names the one instance that may work, so an old one that wakes again runs no step.
- **A fire of the job's own watch goes only to the job** (chosen in this record). The watch is its subject, or the job offered it. It writes no entry of its own in the Work Log, because it belongs to the run of the job. A fire of another watch gives its normal message and also wakes the job.
- **A Wait needs a known time zone of the Owner** (chosen in this record). A guessed zone would wake the job at a wrong time.
- **A chat job queues for a place at the wake** (chosen in this record). A new chat job is refused when no place is free, but a job that already started must not be lost.
- **A step that runs again goes on from its finished tool calls** (chosen in this record), so a retry, a restart, or the pause does not repeat a change.

## Why

- A Side Session knows only the last 6 chat messages. So a repeated search told the Owner the same flat again, and no run knew what an earlier one tried.
- A job can wait only for a tap. Work of weeks needs a wait for a day or for an event, with no new request.
- A model that says "this is new" is a guess. A compared key is a fact.
- With the trust facts on each entry, a public Finding does not close the browser, and outside text does not become trusted when it moves through a log. The check of a Part Brief ([0134](0134-parts-and-the-part-brief.md)) reads the same facts: `knows_private_text` of the job, which code raises from each result and each entry that the job reads. The caller of the check adds the Profile.
- The Owner must be able to trust a Forget. A summary in a notepad or a log is a copy.

## Rejected options

- **A growing history for each subject.** It costs more at each run, and it puts old outside text in each request.
- **Notes as the log.** They mix the work of Billy with the memory of the Owner.
- **A Workflow that must live through the whole Wait.** A deploy or a lost instance would end the work of weeks.
- **One instance that sleeps through the Wait and a second path for a lost one** (chosen in this record). Two paths can wake together, and only the lost one would show a fault in the second path.
- **A card for each correction or deletion of an entry** (chosen in this record). It is a small internal change that an Undo takes back.
- **A redaction of the notepad in place of the end of the job** (chosen in this record). Code cannot know which words came from the forgotten record.
- **A limit for the number of entries** (chosen in this record). No measurement asks for one, and the page size bounds what a run reads.

## When to look at this again

- Owners read entries that no run needs any more, or the table grows to a size that costs time. Then a retention period is the next step.
- A model gives a new Finding key to the same thing often. Then code must normalize keys for each kind of source.
- Owners lose work of a job because of a Forget of a record that the job only listed.

## Known limits

The limits are in [Work Log](../areas/work-log.md#known-limits) and [The Wait](../areas/background-jobs.md#the-wait).
