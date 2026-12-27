# Background Jobs

A Background Job is built: the Owner asks for long work in the chat, a Scheduled Task or a watch needs more than one short run, or Billy finds work for a goal, and Billy starts a job, the job runs its Job Turns in a Cloudflare Workflow, and the result comes as one or more messages and a File. The job reads (Recall and queries, `run_script`, Web Search, MCP reads, and a read of a PDF by page range) and changes records (a Reminder, a Note, an Open Loop, and a draft Tracker entry), and it can offer a watch. The Owner can stop a job and ask for the list of running jobs, and at most 3 jobs that the Owner asked for in the chat run at once. The jobs of Scheduled Tasks, watches, and goals have 3 places of their own and a queue. A job can also [wait](#the-wait) for a date or for a match of a watch and then go on. The Owner can steer a running job in their own words. Code bounds each job by hidden job limits, and at a limit Billy asks "Keep going?".

The accepted design is [decision 0108](../decisions/0108-background-job.md), spec [#768](https://github.com/kacperborowieckb/billy/issues/768). Terms follow [CONTEXT.md](../../CONTEXT.md): Background Job, Job Turn, Job Turn tool set, and job notepad. The code is in `apps/agent/src/background-job`.

Each ticket of #768 adds here the rules that it builds.

## Tools of a run

The rule for each run of Billy, decided in [decision 0133](../decisions/0133-any-wake-starts-the-one-job-engine-and-tools-come-from-facts.md). The code is in `apps/agent/src/run-tools`.

- **Tool facts.** Each tool has a declaration (`ToolDeclaration`) with what it reads, what it changes, if it needs the Owner, if it can take minutes, and if it starts work.
- **Run facts.** `run-facts.ts` has the facts of each run: who started it, how the Owner takes part, what it may read and change, if it has minutes, and if it may start work. `facts-of-run.ts` gives the facts of a kind of Turn, a Schedule, and a Job origin. The [Pause of own work](own-work.md) reads the starter from there.
- **Steps.** A tool that ends or continues a step (`finish_job`) names its engine, Background Job or Part, and a run names the engine of its steps.
- **One function.** `toolsOfRun` gives the tool set from both. No run has its own list. `missingReasonOf` gives the reason for a missing tool.
- **A narrower declaration.** A tool can have a second declaration with the same name. The first one that the run permits is used. The job of a goal gets a `finish_job` with an answer for the goal, and each other job gets the general one. A job gets `change_routine` with only `log` and `triggers` with only `set_up` and `list`.
- **To add a tool**, write one declaration. It reaches each run that its facts permit. `test/run-tools.test.ts` fails for a tool with no declaration and for a tool that code puts into a run by hand, and it prints the table of runs and tools.

## Start

- **One start function.** `startJob` (`background-job/start-job.ts`) starts each job of `owner_message`, `schedule`, `trigger`, and `goal_plan` ([0133](../decisions/0133-any-wake-starts-the-one-job-engine-and-tools-come-from-facts.md) section 2). It gets the subject (the Burst, the page of an Update, the Schedule, the watch, or the Goal Plan), the data, and the trust facts. It is the only place that checks the consent, the pause, the Budget, and the places, and it takes the goal text from the subject. The rest of this section, up to [Jobs of a Scheduled Task and of a watch](#jobs-of-a-scheduled-task-and-of-a-watch), is about the start in the chat.
- **The start tool.** `start_background_job` is a tool of the Owner message Turn, and with other rules of a Scheduled Task Turn and a Trigger Turn. In the chat, its call class is `Read`, and it takes no input. There is no start card. It is a Core tool, so the model sees it with no load ([When to use the browser](conversation-and-turns.md)).
- **The Owner must have written.** Code takes the goal from the text of the Owner's own messages of the Burst. A Burst with no such text (for example a forward alone) gets the refusal, and no job starts.
- **The start context.** Code also keeps each forwarded message of the Burst as Untrusted Content and the id of each File of the Burst. It also keeps the newest `jobEarlierOwnerMessages` (10) messages with the Owner's own words from before the Burst, read from the Inbox, so a goal such as "those flats" has its criteria ([0108](../decisions/0108-background-job.md#4-start) section 4). A forward is never one of them. They explain the goal and are no work of their own. The model writes no text of the job.
- **The results of earlier jobs.** The start context also names the result File of each job that ended as done since the oldest of these messages, at most `jobEarlierResults` (10) of the newest, with no text ([0151](../decisions/0151-a-job-gets-the-results-of-earlier-jobs-and-a-web-result-keeps-its-sources.md)). When the goal is about things that Billy found, the job reads that File, works with exactly those things, and looks up only the missing facts. With no such result it looks again, and says that the list can differ.
- **The start Trust Level** is the Trust Level of the Burst. A Burst with a forward or an `untrusted` File starts an `untrusted` job.
- **The origin.** Each job has an origin. `owner_message` is a job that the Owner asked for. `schedule` is a job of a Scheduled Task, and `trigger` a job of a watch. `goal_plan` is a [Goal Job](goals.md#the-goal-job), which Billy starts. The rules of this page hold for all four. Only the end of a Goal Job differs: its answer is [Goal Help](goals.md#the-result) and waits for the Brief or is a [message of its own](goals.md#what-billy-learns), and its failure sends nothing.
- **The reply.** The model replies in one or two sentences: what Billy will do, and that the result comes as a message. It shows no plan, no cost, and no Stop button. Code adds the button Show me under the reply ([Show me](#show-me)). The Owner stops the job in words ([Stop](#stop)).

- **The true state in each Turn.** The Turn Context Block of an Owner message Turn lists each running job that the Owner asked for, and the last job that ended after the oldest of the 10 messages above: its id, its time, how it ended, and if its message still waits (`jobStatesSection`). It holds no text of a job. When no job runs, it says so. When a job ended, it says that an answer, a correction, a missing detail, or a repeated request after a job with no result needs a new `start_background_job`. It also says that "done" does not mean that the job found an answer, and that a refusal by the safety rule of Billy is never a block by the site. A chat with no such job gets no list.
- **A question ends a job too.** The system text of a Job Turn says that nobody can answer it, and that it does the work with what it has and names the open detail.
- **At most 3 chat jobs.** `BackgroundJobs.start` counts the `running` jobs that the Owner asked for in the chat and inserts the new row in one transaction. At `maxRunningBackgroundJobs` (3) it starts no job, and the tool tells the model to refuse plainly. A job that waits for a tap is `running`, so it counts. A job in a [Wait](#the-wait) does not count.

## Jobs of a Scheduled Task and of a watch

- **The short run decides.** A Scheduled Task Turn and a Trigger Turn have `start_background_job` as an outcome tool. When the work needs more than one short run, the model calls it, and the run ends with no message. The job sends the one message.
- **Before it reads.** Code refuses the call after the run read `untrusted` text in a tool result, made a change, or got a failed or a waiting call. So text of a page or a mail cannot cause a job, and no work runs two times. After a refusal, the short run does the work and answers.
- **The goal is what the Owner approved.** It is the stored prompt of a Scheduled Task with the Prompt Origin `owner_asked`, or the stored goal of the watch version. A Scheduled Task Turn of a `model_text` prompt does not get the tool, and `startJob` refuses it too.
- **The match is data.** The label and the values of a match go into the start context (`wakeData`) with their source and Trust Level, and `untrusted` ones in the Untrusted Content marks. The job starts with the trust facts of the fire, and an `untrusted` fire counts as text that can be private, except one of a public page. So a watch of mail starts a job with a closed web and browser.
- **One job for each fire and each subject.** While the job of a Schedule or a watch runs, waits for its place, or waits for the Owner, a new fire of the same subject starts no second one, and the short run answers. A fire that code handles again after a crash finds its job by the start Event, makes no model call, and ends.
- **Places and queue.** `maxRunningOwnBackgroundJobs` (3) counts the running jobs of the three origins, also when they wait for a tap, but not in a [Wait](#the-wait). A job over it has `waits_for_place`, and its Workflow waits. Each end and each Stop gives free places to the oldest waiting jobs. A chat job never waits for these places (after a [Wait](#the-wait) it can wait for a place of the chat), and these jobs never take a place of the chat.
- **The Budget.** The Usage rows of the jobs of Scheduled Tasks count toward the [Scheduled Task Budget](schedules-and-proactivity.md#budgets). At the Budget no job starts, and a running job begins a [Budget Wait](#the-budget-wait). A job of a watch has no such Budget. Only the job limits and the Owner Cost Limit hold it.
- **The pause.** The [Pause of own work](own-work.md) holds these jobs in the queue, between Job Turns, and between the tool calls of a Job Turn. A held call is refused, and the Job Turn goes on from its finished tool calls after the resume. A result that was ready waits too.
- **Its messages.** The failure and "Keep going?" messages name the goal, because no chat message is near. Quiet Hours hold them as each job message.
- **In the list.** `list_background_jobs` gives these jobs with `startedBy` `scheduled_task` or `watch`. The Owner can steer and stop them in words.
- **The source of its Notes** is the message in which the Owner asked for the Scheduled Task or the watch (`asked_in_event_id`), else the start Event.
- **The Work Log.** Each Job Turn gets the newest entries of its Schedule, watch, or goal and can write new ones. Code writes the result, the cost, and the end of the job into the entry of its run ([Work Log](work-log.md)). A fire that found an earlier job still running is in the Work Log too.
- **Forget.** A Forget of a Schedule or a watch forgets its jobs in the same transaction, with the Traces of their Job Turns and a result that was sent.

## A job that updates a page

- The tap on Update of a [Billy Page](billy-pages.md#update) starts a job with no chat run. Its origin is `owner_message` and its `subject_id` is the page id. One such job runs for each page.
- The goal, the earlier Owner messages, the forwards, and the Files come from the job that made the page. The names of the earlier results that this job read come from there too. The start context also has `pageUpdate`: the page, its source, and the names and types of the fields. The job does not get the old result ([decision 0147](../decisions/0147-a-page-from-research-keeps-its-result-and-update-is-a-job-with-the-same-goal.md)).
- The job starts with the trust facts of the job that made the page.
- The job can make no other page. When it finishes with no new result, code refuses the finish one time. After that, the job can end with words that say why.
- `page_update` of the row holds the new result until the end. `recordFinished` writes it to the page in the same transaction. Each other end drops it.
- A job of the Owner that makes a page sends its card after the texts and the pictures of its result. A Goal Job and its research have no pages.

## Stop

- **One function.** `stopBackgroundJob(jobId, eventId)` stops a job. A stop in words calls it, and so does the Stop button of the "Keep going?" message. It returns `Stopped`, or `NotRunning` for a job that already ended.
- **What Stop does.** In one transaction, code marks the job `stopped` (it clears the start context and the notepad), drops its messages that wait, deletes the drafts of its steps, and withdraws each open card of its steps (`ApprovalWithdrawn` in the Journal). Then code edits each withdrawn card to show that it was withdrawn, wakes the Workflow, and arms the alarm.
- **The next checkpoint.** A Job Turn that runs at the tap goes on until it ends, but its Tool Host refuses each call and drafts no card, its checkpoint is refused, and code drops its drafts. A job that waits for a tap wakes and sees that it ended. Stop sends no result and no failure message. Code deletes the instance as for any ended job.
- **The Stop button** is on the "Keep going?" question, because it answers a question of Billy. A start reply and a list of jobs have only the button Show me ([0146](../decisions/0146-messages-show-no-receipt-lines-and-no-control-buttons.md)). A Stop button of an earlier message still works (offer id `j<job id>`, Telegram data `undo:j<job id>`). A tap answers "Stopped", adds a `receipt` row to the Conversation, and removes the button. A tap after the job ended answers "This work already ended".
- **In words.** The Owner says "stop that", and the model calls `stop_background_job`, a tool of the Owner message Turn only. Its class is `Lasting` with the Owner tap `UnlessInOwnerWords` ([Approvals and trust](approvals-and-trust.md#owner-tap)): it runs at once from the Owner's own words, and it waits for a tap when the Turn has outside text of its own. A Turn with no words of the Owner, such as only a forwarded message, gets a refusal and no card. It takes the id of a job, or none when the Owner names none. With no id, code stops the job only when it is the only one that runs. When several run, code stops none and gives the list, so Billy asks which one. A job that no longer runs changes nothing, and Billy says that the work is over.
- **The list.** `list_background_jobs` is a `Read` tool of the Owner message Turn. It gives each `running` job of the Owner: the job id, the goal in the Owner's words, the start time, the steps done, and whether a card of the job waits for a tap. A job has `startedBy`: `owner`, `scheduled_task`, `watch`, or `billy`, and says if it waits for its place. Under a reply that listed a job with another starter than `owner`, code adds its Show me button. With more than one, each button names its goal. Each time is in the local time of the Owner, or in UTC when their time zone is not known.

### Show me

- **The button.** It stands under the start reply and under the job list (offer id `b<job id>`, Telegram data `undo:b<job id>`). A tap changes nothing in the job, so the button stays.
- **An open browser of this job:** a new picture of the page with one line about the step ([Pictures](browser.md#pictures)), as a normal message in the Channel of the tap.
- **No open browser:** one text that says so, with the goal and the steps done. Billy never sends an earlier picture.
- **A job that ended:** "This work already ended".
- **In words.** `show_current_screen` is a `Read` tool of the Owner message Turn. It keeps the picture as a File of the job, and code sends it after the reply. It returns no page text, so the Turn keeps its Trust Level. With no open browser it returns the running jobs.

## Steering

- **The steering tool.** `message_background_job` is a tool of the Owner message Turn only. Its call class is `Read`: it changes only job state ([0108](../decisions/0108-background-job.md) section 5).
- **The Owner's own words.** Code takes the text from the Owner's own messages of the Burst, as for the start. The model writes no text of the steering. A Burst with no such text gets a refusal, and nothing changes. A forward or a File of the steering Burst does not reach the job.
- **One job.** The input is the job id, from the start call or from `list_background_jobs`. With no id, code takes the only running job; with no running job or more than one, the model gets a plain answer, and nothing changes.
- **A Goal Job** takes steering as each other job. With no id, it counts as a running job.
- **An ended job** (`done`, `failed`, `stopped`, or `forgotten`) takes no words, and nothing changes. The answer tells the model to start a new job when the words answer or correct the ended one, or ask again for work that ended with no result, else to say plainly that the job is over.
- **Storage.** Each steering message is a row of `background_job_steering` (job id, Event id of the Turn, text, time). The Event id keys the row, so a replayed call adds no second row.
- **The next Job Turn reads it.** The fixed context lists every steering message of the job, oldest first, after the goal, as the Owner's words with the Trust Level `owner`: they have no Untrusted Content marks. They do not change the Trust Level of the job, so an `untrusted` job stays `untrusted`. A Job Turn that runs when the message arrives does not see it; the next one does. A job that waits for a tap reads it after the tap. A job in a [Wait](#the-wait) wakes and reads it.
- **Not consent.** A steering message gives no Owner words to the gate. Each call that is not `Read` or `Blocked` still waits for a tap, unless the Undoable rule or a Grant under the rule of a run without Owner words lets it run.
- **At the end.** Code deletes the steering rows when the job ends, when the Owner stops it, and in the Forget step of the job.

## The Wait

A job can rest for hours or weeks and then go on by itself ([#1114](https://github.com/kacperborowieckb/billy/issues/1114), [decision 0135](../decisions/0135-the-work-log-and-the-wait.md#3-the-wait) section 3). The code is in `background-job/job-waits.ts`, `end-due-waits.ts`, and `wait-until-tool.ts`.

- **The start.** A Job Turn ends with the outcome tool `wait_until`: the new notepad, a local time of the Owner, and, for a Wait for an event, the id of an active watch. Each Wait has a latest time. The model gets the watch ids from `triggers` with op `list`. A job that needs a new watch offers it on a card first and waits for it in a later Job Turn.
- **The checks.** Code refuses a time that is not real or is past, an Owner with no known time zone, a watch that is not active, and a Wait over `maxActiveAgentSchedules` (20 with the active agent Schedules). A refusal is a tool result, and the Job Turn goes on.
- **The state.** The job keeps the status `running`. The Wait is on the job row (`wait`): the step after which it began, the latest time, the watch, and, at the end, how it ended and when. The checkpoint of the step and the Wait are one transaction.
- **No instance.** The Workflow instance ends when the Wait begins. The alarm of the Personal Agent wakes the job, and code starts a new instance (`<job id>-<n>`) at the next step. So a deleted instance or a deploy during the Wait changes nothing. `workflow_instance_id` names the one instance that may work. Each other instance of the job gets `Ended` and runs no step. The proof is [here](../verification/agent.md#persistent-jobs-real-instance-proof).
- **How it ends.** With the time (`date`), a match of the watch (`fire`), the latest time with no match (`latest_date`), or words of the Owner (`steering`). The next Job Turn gets one line that says which, and for a match the data that code found, as Untrusted Content when it is `untrusted`. The matches raise the trust facts of the job. Code keeps the newest matches up to `jobNotepadMaxCharacters`, at least one, and names the count of the older ones.
- **Matches count from the start of the job**, or from the end of its last Wait. So a match that came in the Job Turn before the Wait ends the Wait at once.
- **The checks at the wake.** Before a model call, code checks that the Schedule or the watch of the job is still active (a paused watch or one past its end date counts as active), the [Pause of own work](own-work.md), the places, the Owner Cost Limit, and the job limits. With an ended subject the job stops. In the pause a job of own work keeps its Wait until the resume.
- **Places.** A waiting job has no place, for the chat and for own work. At the wake it queues for a place, also a chat job. A job that waits for a tap or for "Keep going" keeps its place.
- **One message for one match.** A match of a watch that is the subject of the waiting job, or that the job offered, goes only to the job: the Trigger Turn ends with no model call and the reason `already_running`. For each other watch, the Owner also gets the normal message of the watch.
- **Stop, steering, and Forget** work at once. Steering ends the Wait, also when the words came in the Job Turn that began it. A Forget and the end of the job delete each instance of the job.
- **In the list**, a waiting job has `waitsUntil` and, for a watch, `waitsForWatchId`.

Known limits:

- The result of a [Part](#parts) does not end a Wait. A job that waits for its Parts ends its Job Turn with `keep_working`.
- A watch that ends or pauses during the Wait does not end the Wait. The job goes on at its latest time.
- A match of the own watch that comes while a Job Turn still runs gives the normal message of the watch. When the job then waits for that watch, the same match also ends the Wait.
- A match that wakes a waiting job is in the wake reasons, but it has no entry of its own in the Work Log.
- An undo of a cancelled Schedule does not bring back its stopped job.
- A rollback to a version before [decision 0136](../decisions/0136-a-goal-uses-the-normal-job.md#known-limits) does not work: there no job can start.

### The Budget Wait

A job of a Scheduled Task or of a goal that meets its [Budget](schedules-and-proactivity.md#budgets) waits for the next local day ([#1117](https://github.com/kacperborowieckb/billy/issues/1117), [decision 0136](../decisions/0136-a-goal-uses-the-normal-job.md)). The code is in `background-job/job-budget-wait.ts` and `job-waits.ts`.

- **When.** Before each Job Turn, after the Owner Cost Limit and before the job limits, code checks the Budget of the origin: the Scheduled Task Budget for `schedule`, the Self-started Budget for `goal_plan`. A job can pass the Budget by at most one Job Turn. A Browser Task in that Job Turn also checks the Budget before each move ([Browser](browser.md#the-browser-task)).
- **What it does.** The job keeps its checkpoint, notepad, and cards. The row gets `budget_wait_until`, the start of the next local day. The Workflow instance ends, and the job gives its place back. The Owner gets no question and no message.
- **How it ends.** The alarm wakes the job at that time, and it queues for a place. In the [Pause of own work](own-work.md) it keeps the wait. When its goal, Schedule, or watch ended, it stops. A Stop and a Forget work at once. Words of the Owner do not end it: the job reads them the next day.
- **A Part** checks the same Budget before it runs, and sleeps until the next local day.
- **A job that already asks "Keep going?"** at a job limit keeps its question, and does not wait for the Budget before the tap.
- **In the list**, such a job has `waitsForBudgetUntil`.

## Job limits

- **Code sets the limits.** The Behavior Config holds the size of one allowance: the cost cap `jobCostCapUsd` (first value 0.5 USD), the step limit `jobMaxJobTurns` (30 Job Turns), and the job time `jobTimeLimitMillis` (1 hour). The model sets none of them. A job with a daily [Budget](#the-budget-wait), of a Scheduled Task or a goal, has no `jobCostCapUsd`: the Budget is its limit of cost, so it never asks "Keep going?" about cost.
- **What counts.** The cost of a job is the cost of its Usage rows, whose Event ids start with `<job id>:` (Job Turns, [Parts](#parts), page reads, Scripts and their reads, and web searches), priced as for the Owner Cost Limit. The steps are the Job Turns done. The job time is the sum of the run times of its Job Turns and its Parts, so a wait for a tap, for "Keep going", for a cost reset, or in a [Wait](#the-wait) uses no job time.
- **The check.** Before each Job Turn, after the Owner Cost Limit, `openJobTurn` checks each limit against the use since the last "Keep going" (`allowance_from_*` on the job row). So a job can pass a limit by at most one Job Turn, which has its own limits. A Browser Task in that Job Turn also checks the cost before each move ([Browser](browser.md#the-browser-task)).
- **The pause.** At a limit, in one transaction, code marks the job `asks_to_keep_going` and queues one `keep_going` message: "This is taking longer than I planned. Keep going?". It names no amount. The message has the buttons "Keep going" (offer id `k<job id>`, Telegram data `undo:k<job id>`) and "Stop" (the Stop button of the job). Only Quiet Hours hold it, as any job message. The job loses nothing: its checkpoint, notepad, and cards stay. The Workflow waits as for a card (`waitForEvent`, checked again each hour) and uses no compute. A retried check sends no second message.
- **Keep going.** `keepBackgroundJobGoing` sets the start of the next allowance to the use at the tap, so each tap gives one more allowance of the same size, also after a Job Turn that went past the cap. Then it wakes the Workflow, and the job goes on with the next Job Turn. The tap answers "Going on", adds a `receipt` row to the Conversation, and removes the Keep going button. A tap when the job does not ask answers "This work already goes on", and a tap after the end answers "This work already ended".
- **Stop** on the question is `stopBackgroundJob`.
- **The Owner Cost Limit** is not a job limit. At a reached window, the Workflow sleeps until the reset and sends nothing.

## Engine

- **One Workflow.** The Workflow `BackgroundJob` (binding `BACKGROUND_JOBS`) is the first Workflow binding of an Instance. The id of the first instance is the job id, and the payload holds only the Owner Id, the job id, and the first step. After each [Wait](#the-wait), a new instance goes on.
- **One Workflow step for each Job Turn.** A step that fails is retried at most 3 times. When the retries end, a last step ends the job as failed.
- **The model runs in the Workflow step.** The Personal Agent serves the job through one `RpcTarget` (`backgroundJobs()`). `openJobTurn` gives the fixed context, the [Tool Host](approvals-and-trust.md#the-tool-host) of the Job Turn, and a target that records Usage and finishes the Job Turn. Each tool call runs in the Personal Agent.
- **A checkpoint for each step number.** Code saves the notepad or the result of a step once. A retried step whose checkpoint is saved runs no model call again.
- **A step that runs again goes on.** The Personal Agent keeps each finished tool call of a Job Turn until its checkpoint is saved. A Job Turn that failed, that a restart cut, or that the pause cut gets these calls with their results and goes on after them, so it does not make a change two times. Its Receipt names each change one time, and each undo stays usable ([#1122](https://github.com/kacperborowieckb/billy/issues/1122)). A call to an outside service that ran at the moment of a crash is not known to code, and the model can make it again. When the last retry crashes before the Job Turn finishes, its changes get no Receipt.
- **An ended job gets nothing.** The Tool Host of a job that ended or was forgotten gives no tools and refuses each call. Only the Usage row of a model call that already ran is still recorded.
- **The engine does not know the tools.** The declared facts of a job give the Job Turn tool set ([Tools of a run](#tools-of-a-run)). `background-job/job-turn.ts` opens each Job Turn. The part that only a goal has comes from `goal-work/goal-turn.ts`.

## Job Turn

- **Tool set.** The facts `runFacts.job` give:
  - Recall and queries: `search_notes`, `list_linked_notes`, `list_open_loops`, `find_files`, `read_file`, and `run_script`.
  - Outside reads: `search_web`, `read_page`, `find_mcp_tools`, and `call_mcp_tool`. A `read_page` call of a URL that is not a Found URL, after outside text, is denied, not asked ([MCP Connections](mcp-connections.md#page-read)).
  - The browser: `run_browser_task` looks something up on a public site with steps ([Browser](browser.md#the-browser-task)). A Stop of the job also ends a running or waiting Browser Task. The system text of a Job Turn tells the model to take what to look for from the words of the Owner, to call the browser first, and to search the Notes only when those words point to a Note: after a read of text that can be private, the browser does not run in that job ([Browser](browser.md#the-browser-task)). It also tells the model to correct a refused goal or URL in the same step.
  - A search for a job that read private text: `start_part` ([Parts](#parts)).
  - Files: `read_file_pages` and `save_job_file`.
  - The change tools ([Changes of records](#changes-of-records)): `set_schedule` (a Reminder; a Scheduled Task stores a Standing Instruction, so the gate refuses it), `capture_note`, `close_open_loop`, `change_routine` with only `log`, and `triggers` with only `set_up` and `list`.
  - Three outcome tools: `keep_working` (the new notepad), `wait_until` ([The Wait](#the-wait)), and `finish_job` (the result, in the language of the Owner's words in the goal). When a step ends with text and no outcome tool, code asks the model one time, in the same step, for the outcome call, so the results of the step are not lost. A step that still ends with no outcome tool fails and is retried. A stopped step gets no such request.
  - An outcome tool does not end the step when the input of another call of the same model step was invalid. The model gets the refusal, corrects the call, and calls the outcome tool again, so a Finding is not lost from the Work Log. Only an invalid input holds the end back: after another refusal, the step ends. At the limit of model steps (`jobTurnMaxToolSteps`), the outcome tool ends the step, so the result of the job is not lost. A [Part](#parts) follows the same rule for its `finish_part`.
  - For a job of a Scheduled Task, a watch, or a goal: `log_work` and `read_work_log` ([Work Log](work-log.md)).
- **Not in the set** ([0133](../decisions/0133-any-wake-starts-the-one-job-engine-and-tools-come-from-facts.md)): a start of a job, a Forget, a connect or disconnect of a service, a change of a Standing Instruction, and the chat-only tools.
- **MCP calls keep their call class.** In a Job Turn, `call_mcp_tool` gives each call its own call class. An `Undoable` write runs under the Undoable rule, and other writes wait for a tap ([Calls that wait for the Owner](#calls-that-wait-for-the-owner)). A service question gets the fixed Side Session reason, not a Server Question.
- **A Script** runs as in the chat. An Intent of a tool that is not in the Job Turn tool set is refused, and an Intent of `set_schedule` follows the same gate as a model call: it runs under the Undoable rule, or it waits for a tap past the change limit. A Script reads MCP services with `api.call` as in the chat ([Code mode](code-mode.md#script-reads)): a read that would make a job card gives `needs_owner`, and a read that the Job Turn denies gives `refused`. A run can wait until the Job Turn deadline (`jobTurnTimeLimitMillis`), which code sets when the Job Turn opens and which the model calls of the Job Turn also use.
- **A PDF by page range.** `read_file_pages` reads at most 30 pages (`maxPdfPages`) of a PDF File, also of a PDF over the 30-page File limit. `find_files` gives the page count of each PDF. Code copies the pages into a new PDF, checks the Owner Cost Limit, and runs the File extractor. The Usage row is `file_extract` with the Event id of the Job Turn. The text of an `untrusted` File comes with the File text mark ([0106](../decisions/0106-file-intake.md) section 4), and each read writes a row of `file_text_reads`. A text over the output limit of the extractor is refused, and the model reads fewer pages. The read runs outside the transaction of the tool call, so its Usage row stays when the extraction fails or is refused, and the storage of the agent is not held while the extractor runs.
- **A long PDF in the chat.** A PDF over the 30-page File limit has the extract state `too_large`. The Turn input line of such a PDF and the system prompt say that a job reads it by page range, and the notice under the reply says "I kept your PDF. It is too long to read in the chat, but I can read it as background work." ([#790](https://github.com/kacperborowieckb/billy/issues/790)).
- **Job Files.** `save_job_file` keeps a long text (at most `jobFileMaxCharacters`, first value 200,000) as a File of the kind `text` with the origin `background_job` and the job id. Code names it ("Notes of a Background Job"); the model sets no field of a File. Its Trust Level is the Trust Level of the Job Turn at the call. The notepad keeps only its id, and a later Job Turn reads it with `read_file`. The Owner does not get this File.
- **Fixed context.** The system text of a Job Turn, the Owner Context Block, and one message with the step number, the current time, the goal, the earlier messages of the Owner, the forwards, the File ids, the job notepad, and the outcome of each call of the earlier steps that waited for the Owner (`done`, `started` for a Part, `failed`, `not confirmed`, `the service asks`, `did not run`, `rejected`, `expired`, `cancelled`, or `waits for the Owner`), and the state or the result of each [Part](#parts). There is no history.
- **No outside text of a Routine.** The Owner Context Block of a Job Turn names an `untrusted` Routine as "a Routine" and leaves out its fields. The Script tool (`run_script`) reads them from the Tracker ids, and that result makes the job `untrusted`. Reason: a job does not need this text for most work, and a stranger can have written it ([#1086](https://github.com/kacperborowieckb/billy/issues/1086)).
- **Job notepad.** The model rewrites it in full at each `keep_working`. Its limit is `jobNotepadMaxCharacters` (first value 4000).
- **Limits of one Job Turn.** `jobTurnMaxToolSteps` (20) and `jobTurnTimeLimitMillis` (5 minutes) in the Behavior Config.
- **Usage.** Each model step writes a Usage row under the Model Task `background_job`, with the Event id `<job id>:<step number>`. The Owner Cost Limit counts it.
- **Cost check.** Before each Job Turn, code checks the Owner Cost Limit. At a reached window, the Workflow sleeps until the reset and sends nothing. Then code checks the [Budget](#the-budget-wait) and the job limits ([Job limits](#job-limits)).
- **The pause.** Before each Job Turn, code checks the [Pause of own work](own-work.md), and for a job of a Scheduled Task, a watch, or a goal also before each tool call. It holds only a job that no chat message started. The Workflow waits as for "Keep going", and the resume wakes it.
- **Trace.** Each Job Turn writes a Trace with the task `job_turn`, the job id, and the step number, under the Event id `<job id>:<step number>`. It names the [Job start](../../CONTEXT.md) (`jobStart`) and its parent (`parent`): the Event that started the job, and the id of the Schedule, the watch, or the goal. A job of the chat has only the Event. The Trace of a [Part](#parts) has the number of the Part too. The Trace keeps the full request, because the context is small, and the names of the offered tools with their input field names for the [Trace skeleton](conversation-and-turns.md#trace-skeleton).

## Changes of records

The call class, the change limit, the Receipt, the card, and the undo of each change are those of the same change in the chat.

- **A Note** has the message that started the job as its source. Its Trust Level is the least trusted of that message and the job. With no such message, the tool saves nothing.
- **An Open Loop** closes as in the chat.
- **A Tracker entry** is always a `draft`, also after a tap on its card. No query counts it. The tool result tells the job to say so, and the Owner confirms the entry in the chat.
- **An offered watch** is `AlwaysAsk`, so it always waits for a tap. Its stored goal is the Owner words of the job. It has no `act`. When the source rule asks for a look first, the tap on the Look card sends the Start card with no model call, as in the chat ([Triggers](triggers.md)), and the job goes on after the first tap. A proposed watch stays as long as a job card (`jobCardExpiryMillis`).

## Trust

- **One Trust Level for the job.** The job row keeps the Trust Level, whether the job got `untrusted` File text, its Source Connections, the own accounts that it read (`own_accounts_read`), and whether it may hold private text (`may_hold_private_text`, [0131](../decisions/0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md)). A job that the Owner asked for starts with false, because its start holds only the Owner's words, forwards, and File ids. Code reads the results of each model step into them and never lowers them. So a job that read one `untrusted` Note stays `untrusted` in each later Job Turn. A job that read an own account has a closed web in each later Job Turn ([mcp-connections.md](mcp-connections.md#the-web-after-private-text)).
- **Entries of the Work Log.** Before each Job Turn, code raises the trust facts of the job from the entries in its input. So a private Finding closes the browser of the job, and a public one does not.
- **Private text for a Part Brief.** `knows_private_text` of the job row is true after any text that is not public, also a Note with the Trust Level `owner` ([Work Log](work-log.md#trust)). It does not count the Profile, and it changes nothing for the browser.
- **No Owner words.** A Job Turn has no Owner words, so each change has the value source `Outside`, and a Grant covers a call only when each value other than its bounds is a Bounded value that code checks ([Approvals and trust](approvals-and-trust.md#grants)). A covered call waits in the Outbox, and the changes above say how the Owner is told.

## Parts

A job that read private text has a closed web. It looks on the web through a Part: a search that gets one short text and nothing else of the job ([#1116](https://github.com/kacperborowieckb/billy/issues/1116), [decision 0134](../decisions/0134-parts-and-the-part-brief.md)). The code is in `apps/agent/src/job-part`. Each job has it, except a Goal Job of the kind `draft`.

- **The start.** The tool `start_part` takes one text, the Part Brief (at most 1,024 characters). Code makes its spaces plain, checks it ([The check of a Part Brief](#the-check-of-a-part-brief)), and stores exactly the checked text. A text that starts at once is a `Read` call. A text that needs a tap is `AlwaysAsk`: the card shows `Search the web: <text>`, and the tap approves that text for one Part. A refused text, or a text with a character that the Owner cannot see, starts nothing.
- **The facts of the check.** The Owner words are the goal, the earlier messages of the start context, and the steering messages, one by one. A forward is not one of them. The public results are the results of `search_web` and `read_page` of the same Job Turn. The job knows private text when its trust facts say so, or when the Owner has a Profile entry, a Routine, or a follow-up habit, because the Job Turn has those in its input.
- **At most 3 open Parts** of one job (`maxRunningBackgroundJobs`). A running Part and an open card count.
- **When it runs.** A Part starts when the Job Turn ends, or at the tap. It is a run of its own: a Workflow instance `<job id>-part-<n>` of the same Workflow, with one step.
- **Closed input.** The model of a Part gets a fixed system text, the Part Brief, and the current time with the time zone. It gets no locale, because code does not store one. It gets no Owner Context Block, Note, File, Work Log, notepad, or Connection text.
- **Only outside reads.** The facts `runFacts.part` give `search_web`, `read_page`, `run_browser_task`, and `finish_part`. The goal of a Browser Task must be words of the Part Brief. A Part changes nothing and starts no Part, and no Script can start one.
- **The result** is a text of at most `jobNotepadMaxCharacters`, the links that the Part found itself, and its sources. The next Job Turn gets it once, as Untrusted Content. It makes the job `untrusted` and does not open the web of the job. The pictures of a Part are pictures of the job, with a number, and the Job Turn sees them when the Part ended.
- **The job waits** while a Part runs, and goes on at the first result. The other Parts keep running, and an open card stays open. A job with only an open card waits for the tap. After a refusal or an expiry, only that Part is over, and the next Job Turn reads `rejected` or `expired`. The next Job Turn also reads which Part failed.
- **It belongs to the job.** The Usage rows (`<job id>:part-<n>`) count in the cost of the job, and the run time counts in its job time. Before a Part runs, code checks the job limits, the Owner Cost Limit, the [Budget](#the-budget-wait) of the job, and the [Pause of own work](own-work.md), as before a Job Turn. The end of the job, a Stop, and a Forget end each Part and withdraw its open card.
- **The end.** `finish_job` ends the Parts that still run and withdraws the open cards of Parts.

Known limits:

- A Browser Task of one Part waits for the Browser Task of another one ([Browser](browser.md#the-browser-task)). The searches and the page reads run at the same time.
- A quote of the result of an earlier Part, or of a page of an earlier Job Turn, needs a tap.
- The row of the Conversation about an answered card keeps the text of the Part Brief after a Forget of a Note that is in it, as for each other card of a job.

## The check of a Part Brief

`start_part` calls the check (`apps/agent/src/part-brief`, [decision 0134](../decisions/0134-parts-and-the-part-brief.md)) before a text leaves the job, and again before a Part with no tap starts.

- **Three decisions.** `checkPartBrief` reads a Part Brief and the facts of the job, and it answers `start`, `ask_for_tap`, or `refuse`. It also lists the details of the text with their source.
- **Start:** the whole text is one unbroken quote of one text that the Owner wrote. Only a small first letter can differ, for example `hotel` for `Hotel`. A quote cannot cut a number or a name: `500 zł` is no quote of `1 500 zł`, and `York` is no quote of `New York`. Code does not find each joined name, for example a name in small letters, at the start of a sentence, or with a joining word (`Rio de Janeiro`).
- **Start also:** the whole text is one quote of a public result, or its address, and the job knows no private text. The Profile, a Note, a File, and an own account are private text. In each other job, a detail of a page needs a tap and names its page.
- **Ask for a tap:** each other text. This includes text that code cannot place, and a new combination of known words, such as `2 March` from "2 people in March".
- **Refuse:** an email address, a phone number, or an Operator secret, also when the Owner wrote it. A tap cannot permit it. A long number that looks like a phone number, such as an ISBN, is also refused. The address of a public result can hold a long number.
- **A form that code does not recognize is not refused**, for example `601x555x012` or `jan at firma.example`. It gets a tap, or it starts when the Owner wrote it in the same form in this job.
- **The author of each job text is a fact.** Only texts with the author `owner` count as Owner words. The task text of a Planned Job has the author `model`.

## Calls that wait for the Owner

- **Undoable changes run.** An `Undoable` change runs with no tap up to the change limit (`maxUnaskedChangesPerRun`, 3), as in a message run of the Owner ([0113](../decisions/0113-standing-permission-over-typed-effects.md) section 8). All Job Turns of a job are one run for the count, and "Keep going" does not reset it. The next `Undoable` change after the limit waits for a tap. [Approvals and trust](approvals-and-trust.md#runs-without-owner-words) has the rule.
- **Each lasting change waits.** The Turn gate of a Job Turn has `eachLastingChangeWaitsForTap`, so each other call that is not `Read` or `Blocked` waits for a tap, and a call that stores a Standing Instruction is refused. [Approvals and trust](approvals-and-trust.md#the-tool-host) has the rule.
- **The changes are told once.** After a Job Turn that changed something with no tap, code keeps its changes in `background_job_changes`, with no message of their own. The next message of the job names them: code adds one plain sentence for each change that the text does not name, with no button. In a message with a card or a question, the sentences come first. A result with only pictures gets the sentences as a last text. When the Brief comes before that message, or the job stops or sends nothing, code adds the sentences to the Brief ([The Brief names the changes of jobs](receipts-and-undo.md#the-brief-names-the-changes-of-jobs)). A Job Turn that failed and runs again names each change one time.
- **One message takes a change.** A job message takes the changes just before it is sent, and a Brief takes them when code plans it (`told_in`). No other message takes them while that message is being sent or that Brief runs. After a failed or interrupted send, the first one that comes takes them. So the Owner can read a change twice after a reset, but never zero times.
- **What is true at that time.** Code looks at each kept change just before it tells it. A change that the Owner undid is not told. A queued call is told as it is then: "I will add ...", or "I added ..." after it went out. When it failed, code already sent one sentence ([Receipts and undo](receipts-and-undo.md#what-the-owner-is-told)).
- **A send that nobody can take back** is the one exception. Code queues one message at once (kind `receipt`) with the line of the send and its button, because the button works only for 20 seconds.
- **The card ask.** The model step loop in the Workflow gets the call that waits from the AI SDK and asks the Tool Host (`askOwner`). The Personal Agent drafts its Pending Approval with the origin `BackgroundJobRun` (job id, step number), the Turn Event id `<job id>:<step number>`, and the expiry `jobCardExpiryMillis` (7 days). A Job Turn drafts each call id once. The model gets the usual "waits for the Owner" result and goes on.
- **Batches of a Job Turn.** When the Job Turn ends, code joins its waiting calls into Batches as for any run (at most 10 calls and the text of one message each), with no "Always" offer. A `start_part` call never joins, because its tap approves one text for one Part. A job that got `untrusted` File text marks its drafts and the Batch `from_file_text`, as a chat Turn does.
- **A job that has more work parks.** With `keep_working`, code saves the checkpoint and a `cards` message in one transaction ("Before I go on with the work that you asked for, these changes wait for your tap:", or a text about searches when at least one card of a [Part](#parts) waits). The Workflow checks the cards of the step, the Parts, and the cards of Parts from earlier steps, and parks with `waitForEvent` (timeout 1 hour). A tap that ends the run of the card, or its expiry, wakes the job (`wakeJobOf`). After a wake or a timeout, the Workflow checks again, so a lost wake costs at most one hour. A job that waits uses no compute and stays `running`.
- **A job that has its result does not wait.** With `finish_job`, the result message holds the card, and the job ends. The card stays open, and a tap runs its frozen calls on the approved path. Only the cards of Parts are withdrawn.
- **A job card starts no reply Turn.** An approved call runs on the approved path of the Call Runner with the tools of the main Conversation. A Reject sends no text.
- **Expiry.** At expiry, the next Job Turn gets `expired`. The system text tells it to finish with what it has and to say which call did not run, and code adds to the result a line for each expired call ("Not done, because the card expired before you answered:"). The normal reminder before the expiry applies.
- **No call twice.** A call of a job runs only after a tap, on the approved path, which runs each call of a card once and records a call that was in flight at a crash as `unconfirmed`. The key of a call is its card (Turn Event id `<job id>:<step number>`) and its place in the Batch. A retried Job Turn first drops the drafts of its step that were never sent, so its new card holds each call once. A step whose checkpoint is saved does not run again: it returns that it waits when its cards are still open.
- **A failed job** drops the unsent drafts of its last step.

## Messages

- **One result.** The result of `finish_job` waits in `background_job_messages` and is sent to the primary Channel. The only progress messages are pictures ([Pictures](#pictures-and-the-form-of-the-result)). A message with the Batch of its Job Turn (`approvals_event_id`) is sent with its card, and the send opens the card.
- **The result File.** In the same transaction, code keeps the full result as a job File (`Result of a Background Job: <goal>`) with the Trust Level of the job. The message row keeps its id.
- **A failed job** sends one message: the goal, the number of steps that it did, and that it has no result. It names the approved changes that ran, says that the changes that it made before stay, or says that it changed nothing. Code adds a sentence for each change that no message named.
- **Only Quiet Hours hold a job message.** In Quiet Hours, code moves the send time to the end of the Quiet Hours. The gate does not check a Mute, a Brief, or a Budget.
- **Write-back.** A sent message gets a `write_back` row in the Conversation, marked `[Background Job, <local time>]`, with the Trust Level of the job.
  - A result of an `owner` job: the text and one line with the id of the result File.
  - A result of an `untrusted` job: a Stub with the id of the result File and no text. So a later Turn reads the result only when it calls `read_file` on purpose, and that read brings the File text mark of an `untrusted` File. When the job read outside text only from the web, the read gives the sources and the links of the job (`webJob`) in place of the File text mark, so the search and the browser stay open and the links are Found URLs. The Stub tells Billy to start a job when the Owner wants work on the result.
- **A failed send** tries again after 5 minutes.

### Pictures and the form of the result

Decided in [decision 0139](../decisions/0139-billy-picks-the-form-of-a-job-result.md).

- **The form.** `result` is one text, or a list in the order that the Owner gets: a text, a picture with an optional comment, or an album of 2 or more pictures. Code refuses an unknown number and a number that is used twice. The model then corrects the call in the same step.
- **The defaults.** When the model places no picture, code sends each picture that the Owner did not get yet after the text, one by one. When it places one, the others stay out. `leaveOutPictures` leaves out all of them.
- **During the job.** `send_pictures` queues a message of the kind `pictures`: one picture, or an album. These pictures do not come again by default. Quiet Hours hold the message.
- **A failed job** sends its failure message and then each picture that the Owner did not get yet.
- **The items.** A message keeps its parts in `items` and the number of sent parts in `items_sent`. Code sends the parts one by one. A new try goes on after the last sent part. Before each part, code checks that the message is still in the queue, so a Stop or a Forget holds the parts that are left. One loop sends at a time, in the order of the queue. The last text has the card and the buttons. A result with only pictures gets a short text for them when it has a card or comes from a watch.
- **Links and comments.** Code writes the link of each picture. A comment of the model in the result replaces the comment of the browser.
- **A prepared form.** The model places the message of a [form errand](browser.md#a-form-errand) as `{"form": n}`, and code writes its text. When the model places none, code adds the text of each form after the result. Code refuses an unknown number and one that is used twice. A failed job also sends these texts.
- **A form with a card.** The [Form Card](browser.md#the-form-card-and-the-send) waits as the other cards of a job, and the job goes on after the tap. Code queues the message about the send with the kind `form`, so the Owner gets it also when the job ended. A settled form is never placed again: a result that places only this form ends the job with no message.
- **The history** gets the text of the result with a line for each placed picture (`[Picture: <comment and link>]`), and for `send_pictures` only the number of pictures.

## Grants

Decided in [decision 0113](../decisions/0113-standing-permission-over-typed-effects.md). The rules of Grant cover in a Job Turn are in "No Owner words" above.

- **Stays.** A Background Job does not use Stored Scripts. A Revoke does not stop a job.

## Storage and Forget

- **The job row** (`background_jobs`): job id, Owner Id, origin, status (`running`, `done`, `failed`, `stopped`, `forgotten`), Workflow instance id, start Event id, the id of its Schedule, watch, goal, or updated page (`subject_id`), the Event in which the Owner asked for it, the ids of the records that it read (`record_ids`), whether it waits for its place, its [Wait](#the-wait) with the number and the due time of the next instance, the end of its [Budget Wait](#the-budget-wait), the URLs that it found and named in its notepad (`found_urls`), start context, trust facts, notepad, steps done, job time, the use at the last "Keep going", whether it asks to keep going, and times. When a job ends, code clears its start context, notepad, and found URLs. A job that ends as done keeps the found URLs that stand in its result.
- **Delete at the end.** Code deletes each Workflow instance of the job `endedJobInstanceDeleteDelayMillis` (1 minute) after the job ends, so the last step can return first. The alarm runs at that time also when code arms it again after that time. After a failed delete, the alarm tries again 5 minutes later, until the delete succeeds. The Personal Agent keeps the time of the next try in memory, so after a restart it tries at once.
- **The Parts** (`background_job_parts`): one row for each Part, with its text, state, result, and the Job Turn that started it. Code deletes the rows when the job ends in each way. The instances of the Parts are deleted with those of the job.
- **The pictures** (`background_job_pictures`): one row for each picture that the job can place, with its number, File id, link, comment, the Job Turn or Part that took it, and whether it was sent. Code deletes the rows when the job ends in each way. The Files stay until a Forget.
- **The forms** (`background_job_forms`): one row for each [form errand](browser.md#a-form-errand) of the job, with its number, the Event of its Job Turn, and its report: the Prepared Forms with their saved paths, or the reason of the stop. It also holds when code asked for a detail (`asked_at`), when the send started (`send_started_at`), how it ended (`send_outcome`), and the tap that a new card answers (`answers_tap`). Code deletes the rows when the job ends in each way, and with a Forget. The message that the Owner got stays.
- **Job Files.** A File that a job made has the job id in `files.job_id`. A text File has no original in R2: its extract is its text. A screenshot of a Browser Task is a `photo` File with its picture in R2, and its extract is its caption.
- **Forget of the Owner.** `forgetEveryBackgroundJob` marks every job `forgotten`, withdraws the open cards of the jobs as Stop does, and records the step "stop and delete the background jobs" in `forget_runs`. The step deletes each instance (which stops a running job), each job row, each waiting message, and each File of the job, with its original in R2 and its `file_text_reads` and `file_record_copies` rows. The search index triggers delete the index rows, and code optimizes the index, so no deleted text stays in it. Forget-me for the account calls it through `deleteEveryBackgroundJob`, which fails when an instance is not deleted, so the deletion runs again. A removal of a friend stops every job first (`stopEveryBackgroundJob`), and no job sends a message after it ([Invites](invites.md#remove-a-friend)).
- **Forget of a record.** The job row keeps `record_ids`, the ids of the records that its Job Turns read. A Forget of one of them takes the job as a whole: a running job stops and sends nothing, and an ended one loses its Job Turns, Traces, Files, and sent result ([Work Log](work-log.md#forget)). The Profile and the Routines are in the input of each Job Turn and not in `record_ids`. So a Forget of a Profile entry or a Routine also takes each running job that has a Part or an open card of a Part, because its Part Brief can hold that text.
- **Manifest.** `background_jobs`, `background_job_messages` (its `text`, `receipt`, and `items` columns are Owner content), `background_job_changes` (its `receipt` column is Owner content), `background_job_pictures` (its `url` and `caption` columns are Owner content), `background_job_forms` (its `report` column is Owner content), `background_job_steering`, `background_job_parts` (its `brief` and `result` columns are Owner content), and the binding `BACKGROUND_JOBS` have entries ([Storage and Forget](storage-and-forget.md)).

## Known limits

- A Job Turn that the pause stops between two tool calls runs again after the resume, so its reads cost again. An `Undoable` change that it made stays, with its Receipt, and the new run can make it again.
- A job of a Scheduled Task or a watch that waits for a tap keeps its place, so 3 such jobs hold the queue until a tap, an expiry, or a Stop.
- The result of a job does not say that its Scheduled Task was late.
- A read of the Profile is not in the reads of a job, and a job that ended before [#1113](https://github.com/kacperborowieckb/billy/issues/1113) has none ([Work Log](work-log.md#known-limits)).
- `call_mcp_tool` in a Job Turn answers a service question with the Side Session reason. A read that waited for a tap runs on the approved path with the tools of the main Conversation, so a service question there can still ask the Owner.
- Each `read_file_pages` call runs the extractor again. Code keeps no page text unless the model saves it.
- The Owner does not get a text File of the job with the result message. A later Turn reads the File.
- Telegram shows the comment of a picture in an album only when the Owner opens the picture. The app shows an album as single pictures.
- When a tap on Show me runs again after a crash, the Owner can get two new pictures.

- A crash while a message is sent leaves it in the state `sending`, and code does not send it again when no part was sent yet. After the first part, code sends the rest 5 minutes later. A message with a card is sent again 5 minutes after a send that did not end, so it can arrive twice, and its card opens once. Code arms the alarm for the retry before it sends, and the hourly check of a waiting job tries it too; Quiet Hours hold it as any job message.
- The 7 days of a job card count from the draft, not from the send. A card held by Quiet Hours expires that much sooner.
- A steering message does not wake a job that waits for a tap or for "Keep going". The job reads it after the tap.
- The steering messages of a job have no count or size limit beyond the length of the Owner's messages. The job cost cap bounds what they cost in the Job Turns.
- A Job Turn that crashes before it ends adds no job time; its retry does.
- The Stop button of a "Keep going?" message stays after a "Keep going" tap.
- A job that a Forget ends while it asks to keep going keeps its buttons until a tap answers that the work already ended.
- The local Workflow engine logs "Aborting engine: User called delete" for each delete in tests. This is not an error.

## Why

- Long work must not block the chat, and a Workflow keeps checkpoints and waits with no compute ([0008](../decisions/0008-workers-paid-plan.md), [0108](../decisions/0108-background-job.md)).
