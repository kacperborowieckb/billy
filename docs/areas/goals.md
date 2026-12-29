# Goals

The current rules for Goal Plans: the plan that Billy keeps for each goal of the Owner. The design is [decision 0118](../decisions/0118-goal-plans-and-one-self-started-budget.md) for the plans and [decision 0119](../decisions/0119-quiet-looks-and-the-back-off-of-a-goal.md) for the looks, spec [#1003](https://github.com/kacperborowieckb/billy/issues/1003). Terms follow [CONTEXT.md](../../CONTEXT.md). [Decision 0121](../decisions/0121-goal-job.md), spec [#1004](https://github.com/kacperborowieckb/billy/issues/1004), is for the Goal Job, [decision 0122](../decisions/0122-suggested-watch.md) is for the suggested watch, and [decision 0123](../decisions/0123-lessons-from-self-started-help.md) is for what Billy learns. [Decision 0137](../decisions/0137-planned-jobs.md) is for the Planned Jobs. The code is in `goal-plan`, `planned-job`, `quiet-look`, `goal-work`, `goal-watch`, and `goal-lesson` of `apps/agent/src`.

## The plan

- **Fields.** `goal` is the words of the Owner, copied from a message or a Profile fact. `why`, `doneWhen`, `nextStep`, and `billyCan` are notes of Billy. Each text has at most `maxPlanTextCharacters` (200) characters.
- **State.** `active`, `paused`, or `ended`. An ended plan has the reason `reached` or `stopped` and stays in the store.
- **One plan for each goal.** Code starts no plan when another plan has the same goal. It compares the words with no regard to case, spaces, and punctuation. In the Night Review, a goal whose words hold the goal of a plan, or the other way round, is the same goal too.
- **A plan is data.** It is no Standing Instruction, raises no Trust Level, and permits no change in a service. Its one permission is that Billy can [plan the next job](#planned-jobs) of an active goal. It is not in the Owner Context Block: the model reads the plans with `goals` op `list`.
- **Untrusted notes.** A plan has one Trust Level for its notes. `untrusted` notes are in the Untrusted Content marker when a tool gives them to the model, and they never enter the goal step.
- **Trust of the notes follows the value source.** `goals` uses the shared rule for saved values (`approval/saved-value-trust.ts`). The note in [decision 0121](../decisions/0121-goal-job.md#2-the-consent-rule) also states this rule.
  - A text in the Owner words of the Turn is `owner`, also in an `untrusted` Turn.
  - Another text is `owner` only when the run read no outside text.
  - Thus a plan gets `owner` notes in an `untrusted` chat when its goal and its four notes are in the Owner words.
  - In a run that read outside text, a note that is not in the Owner words is `untrusted`.
  - A start takes the level of its goal and its four notes. One text that is not `owner` makes the plan `untrusted`.
  - A change that writes the goal or notes makes the plan `untrusted` when one written text is not `owner`.
  - An `owner` plan stays `owner` when each written text is `owner`.
  - An `untrusted` plan becomes `owner` only when a change writes all four notes.
  - In a run that read outside text, the four notes, the goal, and `ownerSaid` must also be in the Owner words.
  - In a run that read no outside text, the change of all four notes is enough. That run cannot see the old notes: `goals` op `list` gives `untrusted` notes in the Untrusted Content marker, and that marker makes the run read outside text.
  - A change with no goal and no notes keeps the level, for example `stopHelp`, `startHelpAgain`, `webSearch`, or a pause. An undo puts back the earlier level.
  - After a tap on an Approval card, the Owner words are those of the question Turn. The tap itself does not make a text `owner`.
- **Routines.** A plan holds the ids of its [Routines](routines.md) and no numbers. The Routine counts, and the model reads the numbers with the Routine tools.
- **Links.** A plan holds the ids of the Profile facts that name its goal. So an ended plan also stops a new plan from the same fact.
- **Records.** The Journal Entries are `GoalPlanStarted`, `GoalPlanChanged`, and `GoalPlanQuestionAsked`, with ids and no text.

## In the chat

- **The tool.** `goals` is a [joined tool](background-jobs.md#joined-tools). Its ops for a plan are `start`, `change`, `pause`, `continue`, and `end`, and its ops for the [Planned Job](#in-the-chat-1) are `plan_job`, `change_job`, and `stop_job`. `list` gives each plan with its Planned Job. It is a Deferred tool of the main Conversation, in each Channel. `list` is `Read`, and each other op is `Undoable`.
- **Start.** When the Owner names a goal, the model starts a plan with no question. Code refuses a `goal` that is not in an own message or a Profile fact of the Owner.
- **Owner words.** A start or a change runs only in a reply to a message that the Owner wrote, or after a tap of the Owner. The goal of a start, and the `ownerSaid` of a change (the words that ask for it), must be in that message. A forward has no Owner words.
- **After outside text.** When the run read outside text, such as a web page or an email, a change, a pause, a continue, or an end also needs the goal in the Owner's message. Else it waits for a tap. One change needs only the words of the Owner: a [stop or a new start of a kind of help](#what-billy-learns) with no other field. So outside text cannot order a change of a plan.
- **Receipt and undo.** Each change that ran with no tap has a Receipt item and an undo in words ([receipts-and-undo.md](receipts-and-undo.md#saved-a-change-that-billy-made-by-itself)). The reply of Billy says it. The undo of a start ends the plan.

## The goal step

The Night Review has the step `goals` with the Model Task `goal_planning`. It follows the rules of [the nightly run](schedules-and-proactivity.md#the-nightly-run). It runs after the steps `memory`, `outcomes`, `goal_help`, and `habits`.

- **Input.** Only records with the Trust Level `owner`: the Profile facts that no plan links to, the new own messages of the Owner with the reply before each one, all plans, and the Routines. A linked Routine of an active plan has its streak and its numbers of the week, unless it was the evidence of an earlier question.
- **Goals from before this feature.** The fact cursor starts at the oldest Profile fact, so the first nights read them all, about `maxUnaskedChangesPerRun` (3) facts each night. The message cursor starts at the newest message of the migration.
- **No new input, no call.** A night with no new fact, no new message, and no changed number of a linked Routine makes no call.
- **Answer.** `newPlans`, `sameGoals` (a fact that names the goal of a plan), and `reached`. Code checks each entry alone and drops only the one that fails.
- **Checks.** The goal must be a part of its source, letter by letter. A goal that a plan has gets only the link to the fact. Code drops a text that holds an Operator secret.
- **A refused plan.** When code refuses a new plan and nothing else of the answer was used, the step counts as failed and reads the same input again, at most 3 nights. When a part was used, the fact cursor stays, so the next night reads the other facts again. The message cursor moves, so a refused goal that only a message names is not planned at night.
- **No tools.** The step and the tool make no Web Search. A [Quiet Look](#the-question-before-a-web-search) can.

## In the Brief

- **New plans.** Code adds to the next Brief one plain sentence for each plan of the Night Review that no Brief told, with no button: `I made a plan for your goal "run a marathon", and the next step is: <text>` ([0146](../decisions/0146-messages-show-no-receipt-lines-and-no-control-buttons.md)). A plan that the Owner started in the chat gets none, because the reply said it. A plan that ended before the Brief gets none.
- **Before any work.** Until a Brief, or the message that [takes its place](#with-no-brief), told a plan of the night, no Quiet Look works on it and no Planned Job starts for it.
- **Once.** A plan counts as shown only after that Brief is sent. A Brief that fails leaves the lines for the next one. An unconfirmed send leaves them too, so the Owner can see a line twice but never zero times.
- **A stop in words** ends that plan only, and so does a Stop button of an earlier Brief. The same fact or the same goal starts no new plan at night. The Owner can continue it in words.
- The Run block gives the model only the counts. When the model writes no text, the message is the code lines alone.

### With no Brief

The news about goals does not need the Brief ([0152](../decisions/0152-the-brief-is-permanent.md)). When no daily Brief is active, a [Quiet Look](#the-quiet-looks) sends it before it looks for new help:

- **What.** The lines about new plans, at most one question, and the Goal Help that waits, with their buttons, in one message. The order and the texts are those of the Brief, and code writes them with no model call.
- **When.** Only when the rules for a Check-in give `Send`: no Quiet Hours now, and room in the send Budget. Else the news waits for a later look. The message counts toward the send Budget and records an Outcome.
- **Then the look ends.** So one look sends at most one message.
- **A muted goal stays silent.** Its help waits, because a message of its own is what the Owner did not want.
- **Once.** The rules of the Brief hold: news counts as told only after a send that may have reached the Owner, and a reset after the send does not send again.
- When the Owner turns the Brief on again, the news that waits comes in the Brief.
- The other sections of this doc say "the next Brief". With no active Brief, this message takes its place.

### The question about a reached goal

- The goal step names an active plan and its evidence: an Owner message, or a linked Routine. Code then opens a question. Each plan has at most one question that waits.
- The next Brief asks it: `Your goal "learn Spanish" looks reached. Is it done?`, with the buttons Done and Keep going. One Brief asks about one goal. A Brief with this question has no [Profile question](schedules-and-proactivity.md#the-profile-question).
- **Done** ends the plan with the reason `reached`. **Keep going** and no answer keep the plan active.
- The same evidence never opens a second question. A change of the goal or of `doneWhen` deletes the questions of the plan, because "done" means something else then.

## The Quiet Looks

A Quiet Look is a silent run in which Billy asks: what is new, and can I do something about a goal now? `runQuietLook` (`personal-agent/fired-quiet-look.ts`) is its interface.

- **When.** Three Daily Schedules with the Action `QuietLook` and the slots `first`, `second`, and `third`, at 1/6, 3/6, and 5/6 of the time between two Quiet Hours (10:20, 15:00, and 19:40 with the default). Code sets them at the end of a run of the Inbox when the time zone is known and a plan is active, and moves them when the Quiet Hours or the time zone change. The Schedule tools do not change them.
- **At most three.** A look starts only on the local day on which it was due, outside Quiet Hours, and when fewer than three looks started that day. When several looks are late together, only the last one runs. The table `quiet_looks` has one row for each started look. A look whose row exists makes no second model call: it ends as `interrupted`, or only finishes its send.
- **What is new.** Code compares each source with `quiet_look_subjects`, the state that an earlier look saw:
  - an active plan with a new version, or one that no look worked on for `daysBetweenLooksAtAnUnchangedGoal` (7) days
  - a Yes of the Owner under a question of an earlier look
  - an event of Google Calendar in the next `daysOfCalendarAhead` (7) days, once when it appears and once in its last 24 hours; a repeating event once every `daysBetweenLooksAtARepeatingEvent` (30) days, so a yearly birthday is new each year and a weekly meeting is not new each week
  - an Open Loop that is not muted, once when it appears and once in the 24 hours before its due time
- **Which goals.** Only an active plan, with no help that waits for the Owner, and not in its quiet week. A paused or ended plan gets no look and no message.
- **Nothing new, no model call.** The look ends with the result `nothing_new`. It also makes no call when no goal can get help.
- **No calendar.** When Google Calendar is not connected, or the read fails, the look uses the plans and the Open Loops. The Owner gets no message about it.
- **The calls.** All use the Model Task `quiet_look`. The first call picks at most one goal and the news that help it. The second names the topic of a goal that has no Web Search rule. The third does the work. A fourth call runs only when the Owner got earlier help with outside text for the goal, and says if the new help repeats it. An answer that code cannot read ends the look as `failed`, sends nothing, and leaves the news for the next look. Only the topic call differs: then the look goes on with no Web Search.
- **Tools.** Only the work call has tools, and they only read: `notes` (op `search`, `linked`, and `open_loops`), the read tools of the Connections, `run_script`, and `search_web` and `read_page` when the plan permits them. Code refuses each call whose call class is not `Read`, with no Approval card. Calendar text and Connection text make the run `untrusted`, so it changes no plan and gets no Web Search. When the look starts with such text, the web tools are not in its set. A look about a calendar event can still search another Connection, for example the mail ([Own accounts together](mcp-connections.md#own-accounts-together)). The text of earlier help with outside text is not in the work call, so it does not take the Web Search and the plan updates from later looks. One case differs: the look after a Yes gets the text of that question, because it must go on with it.
- **Plan updates.** The work call can give a new `nextStep` and `billyCan`. Code writes them as the change `noted`, with no Receipt item.
- **Records.** A look writes its result, its Usage, its help, and [one reason](own-work.md#one-reason-for-each-wake) for each active goal. It has no Turn Trace.

### Goal Help

Goal Help is what a look brings. The table `goal_helps` keeps it.

| Kind | What the Owner sees | Buttons |
| --- | --- | --- |
| `result` | One sentence that says what is ready | Show me sends the stored result, or Add to calendar. Not now |
| `question` | One decision that Billy needs | Yes is news for the next look. Not now |
| `web_search` | The question before the first Web Search | Yes, No |
| `watch` | [The suggestion of one watch](#the-suggested-watch) | Start, Details, No |
| `plan_paused` | The line that says that code paused the plan | None |

- **Its own message.** Only help that loses its use before the next Brief, when the goal is not muted, when the help of a Goal Job has [earned it](#what-billy-learns), and the rules for a Check-in give `Send`: no Quiet Hours now, and room in the send Budget. A send after a restart checks both again. It is a Proactive Message, so it counts toward the send Budget and records an Outcome.
- **In the Brief.** All other help is in the next Brief with its buttons. One Brief has one question. The order is: the reached goal, the oldest question of a look or a Goal Job, the Profile fact. A suggested watch is such a question.
- **Once.** Code plans the help into its message before the send, and marks it as told when the message may have reached the Owner. A send that surely failed leaves it for the Brief. Help with the same text or the same result as earlier help of the goal is dropped, and so is help that the fourth call finds in earlier help. Help that waits for a Brief longer than `daysHelpWaitsForBrief` (7) days is dropped.
- **In words.** `goals` with op `list` gives the told help that has no answer, with its result, so the Owner can ask for it in words. It leaves out a suggested watch, because only the tap on Start can start it. It also gives [what Billy learned](#what-billy-learns) for each goal.
- **The Outcome of a tap.** Show me, Yes, and Start record `acted` for the message, and Not now and No record `replied`.
- **A tap is an answer, not a permission.** Yes lets the next look go on. Sending, booking, and paying stay with the gate of the chat.

### The back-off

An Outcome is a stop rule only here:

1. Two ignored messages in a row about one goal: the goal gets no look for `quietDaysAfterIgnored` (7) days after the end of the last response window.
2. Then one try, with the instruction to bring something clearly smaller.
3. Ignored too: code pauses the plan, and the next Brief says so, unless the Owner continued the plan before it.

Help in a Brief counts with the Outcome of that Brief. A message counts once, also when it brought an answer and a suggested watch, and an answer to one of them counts for both. A tap, a reply, "less of this", and a change or a continue of the plan in words end the back-off.

### Less of this goal

"Less of this" after a goal message mutes the goal ([less of this](schedules-and-proactivity.md#less-of-this)). Its help then comes only in the Brief, and with no Brief it waits. After a [message with news about several goals](#with-no-brief), it mutes each of them. The Owner can take the Mute back in words.

### The question before a Web Search

A plan has the field `webSearch`:

| Value | Meaning | May a look search? |
| --- | --- | --- |
| none | No look worked on the goal yet, or the topic answer was not readable | No |
| `open` | The topic is not health, money, or a relationship | Yes |
| `ask_first` | The topic is one of the three, and the Owner was not asked | No |
| `asked` | A Brief asked, and there is no answer | No |
| `allowed`, `refused` | The Owner answered, with a tap or in words | Yes, no |

- When the Owner stopped `research` for the goal ([what Billy learns](#what-billy-learns)), no look searches, whatever the value is.
- When Web Search is off for the Instance ([Web Search](mcp-connections.md#web-search)), no look searches, Billy asks no question about a search, and no `research` job starts or is planned. A request for one in the chat gets the answer that Web Search is off. The rules for a `draft` job do not change: its goal still needs its topic, and a goal with `ask_first` gets no draft job.
- The topic call sees only the words of the goal. When it is not sure, its instruction says not to answer `other`.
- Code opens the question only when the work call answers `needs_web_search`, and at most once for each goal. An answer counts for that goal only.
- A change of the goal itself clears the value. An undo does not bring back an earlier yes.

## The Goal Job

A Goal Job is a [Background Job](background-jobs.md) with the Job start `goal_plan`: Billy starts it for a goal with no request of the Owner. It has the engine, the tools, the limits, the Waits, and the Parts of each other job. `chooseGoalJob`, `goalTurnOf`, and `keepGoalAnswer` (`goal-work/`) are the interfaces of the part that only a goal has.

### The start

- **A Quiet Look names the goals.** Before its usual calls, a look makes one small call with the Model Task `quiet_look`. It names each goal whose next step can move now with facts or with a draft, says which of the two kinds it is, and names the private words of that goal and of its earlier help.
- **The oldest goes first.** Code starts at most one job from each look: for the named goal whose last job is the oldest. A goal with no job yet is before all others.
- **No call when no job can start.** The call runs only when an active goal has news that code or the Owner wrote. A goal with `untrusted` notes, with a running job, with `webSearch` `refused` or `asked`, with help that waits for the Owner, in its quiet week, or with [both kinds stopped](#what-billy-learns) gets no job. The call sees the kinds that are open for each goal and how its last jobs ended, and code refuses another kind.
- **The first job of a goal** needs its topic, as for a look. For `ask_first`, the look opens [the question](#the-question-before-a-web-search) when the choice is research, and starts no job. When the choice is a draft, it also starts no job, and goes on with its usual work. After that, only `research` is open for such a goal until the Owner answers Yes.
- **The look ends** as `job_started`. A look that starts a job does no other work. The job starts with [`startJob`](background-jobs.md#start), so the pause, the consent, the Budget, and the 3 places of own work decide as for each other own job. The goal of the job is the words of the plan.
- **The pause.** The [Pause of own work](own-work.md) holds a running job at its next Job Turn, and the job goes on after the resume. It starts no look and no job.
- **The end of the goal.** Before each Job Turn and before it keeps an answer, code checks that the plan still wants this work: it is active, web searches are permitted, the goal and "done when" are the same, and the Owner or a lesson did not stop the kind. Else the job ends as `stopped`, also in a Wait. A Forget of the plan removes the job in the same transaction.

### What it can do

- **The tools of each job.** It reads Notes, Files, the Connections, the web, and a browser, runs Scripts, waits, and looks on the web through [Parts](background-jobs.md#parts). A change waits for the tap of the Owner, as in each other job. When a finished job has such a card and no answer, the card comes as one message. It cannot change the plan or start a job.
- **Two kinds.** A `research` job finds one answer. A `draft` job writes one draft and has no web tools: `search_web`, `read_page`, `run_browser_task`, and `start_part` are not in its set.
- **What it knows.** The goal, its notes, the earlier help of the goal, the [Work Log](work-log.md) of the goal, and what a normal job knows.
- **Private words.** Code does not send a query of `search_web` or a goal of `run_browser_task` that has an email address, a phone number, a private word of the goal or of its earlier help, or a long number from its input (`goal-work/private-query-words.ts`). The brief of a Part with such a word waits for the tap of the Owner, who sees the exact text. Code cannot see a name that the choice call did not mark, or a marked name in another grammatical form. Only the instructions cover these.
- **Pages are data.** Text on a page starts no job, plans no job, changes no plan, and gives no permission.

### The money

- A Goal Job has the limits of [steps and time](background-jobs.md#job-limits) of each job. Its limit of cost is the daily Budget: its cost counts toward the [Self-started Budget](schedules-and-proactivity.md#budgets).
- **At the Budget** the job waits for the next local day with a [Budget Wait](background-jobs.md#the-budget-wait), and then goes on from its notepad. The Owner gets no question and no message.

### The result

- `finish_job` of a Goal Job has the outcome `result` or `nothing_useful`. A result has one sentence for the Brief, the full answer, and at most 3 sources. Code refuses a URL that no search, no page, and no Part of this job gave. After a web search or another read of the web, a result needs a source. A draft has none.
- **In the Brief.** The result is a [Goal Help](#goal-help) of the kind `result` and waits for the next Brief. Only an urgent result of a kind that [earned it](#what-billy-learns) is a message of its own. It goes out as the message of the look that started the job, so a job sends at most one: in the transaction of the end of the job, code sets the done Inbox Event of the look to `pending` again, and the next run of the Inbox sends the message with no model call.
- **Add to calendar.** When the answer is one event in the future and Google Calendar is connected, this button comes in place of Show me. A tap sends an Approval card with the exact event. Nothing is added before the Approve.
- **The Work Log of the goal.** Code writes how each job of a goal ended. `goals` with op `list` gives the newest done and open steps from it. The next look and the next job read it.
- **After a failure** the Owner gets no message, but for [a form that they know](#a-form-for-a-goal). A failed end is news for a look on a later day, one time. After two failures in a row, or an end with nothing useful, the goal gets no job until it has other news.

### A form for a goal

Decided in [decision 0165](../decisions/0165-a-form-of-own-work-becomes-an-errand-of-the-owner.md).

- **A `research` job can prepare a public form** when the words of the Owner show that they want it done. The [Form Card](browser.md#the-form-card-and-the-send) names the goal. Nothing is sent before the tap. A `draft` job has no web, so it prepares no form.
- **The job does not end while a Form Card or a question about the form waits.**
- **It becomes an errand of the Owner** when they answered: a tap, an ended card, a question about a detail, or words to the job (`form-errand.ts`). It then has the general `finish_job`: its result is a message at once and not help for the Brief, and a failure has a message. The private words, the Budget, the Pause, and the end of the goal stay the same.
- **New words of the Owner** that come in the last step stop the end of the job, also before it is an errand.
- **A form with no card** gives a message with the link as a part of the help.

## Planned Jobs

A Planned Job is the one next job that Billy, or the Owner in the chat, set for an active goal: a task, a due time, a reason, the kind of the job, and the Findings that it needs. The active plan is the permission, so it needs no tap. The code is in `planned-job/` and `personal-agent/fired-planned-job.ts`.

### The planning step

- **When.** At the end of a job of the goal (`planJobAfterJob`), in a Quiet Look that started no job (`planJobInLook`), and in the chat with `goals` op `plan_job`.
- **Which goal.** Code picks one goal for each step: the one whose last job is the oldest. It skips a goal that `planningBarOf` stops, a goal in the [back-off](#the-back-off), a goal with a running job, and a goal with an open Planned Job. It asks again about a goal only after a change of the plan, a new end in its Work Log, a missed job, or the days of an unchanged goal.
- **`planningBarOf` is the one gate.** It stops a plan that is not active, a plan of the Night Review that no Brief has told yet, a plan with `untrusted` notes, a goal whose web search waits for a Yes or got a No, and a goal with each kind of help stopped.
- **The input.** One JSON object with the goal, its notes, the open kinds, the lines of the [Work Log](work-log.md), the last missed task, and the tasks that the Owner stopped. A Finding gives its id, its time, if it is new, its hosts, its dates, and its numbers (`findingFactsOf`). Its text and its key are there only with the Trust Level `owner`. The key of a Finding that the Owner corrected is never there, because it still comes from the earlier run. So the input holds no text of a page, a mail, or a stranger.
- **The answer** is one job or none. The new job keeps the ids of all records that the input came from, so a [Forget](work-log.md#forget) of one also takes the job that it started. Code drops the answer when it names a Finding that was not in the input, a past time, a kind that is not open, or an Operator secret.
- **A Forget during the call.** The step after a job runs beside the chat, so a Forget can run while the model answers. Code saves the answer only when each Work Log entry and each Planned Job of the input is still stored (`shownRecordsAreStored`). If not, it drops the answer, and a later step asks again with the records that stay.
- **The money.** The call has the Model Task `quiet_look` and counts toward the [Self-started Budget](schedules-and-proactivity.md#budgets), which code checks before it.

### The job

- **One open job for each goal.** A new one replaces it. A pause, an end, a No to web searches, and a change of the goal or of "done when" close it.
- **At its time** the `PlannedJob` [Schedule](schedules-and-proactivity.md#schedule-store) fires, code checks the gate again, and `startJob` starts a normal [Goal Job](#the-goal-job) with the task and the Findings as data. An untrusted Finding is in the Untrusted Content marker, and its trust facts count for the job.
- **The task gives no permission.** It is no consent, it covers no Grant, and in a [Part Brief](background-jobs.md#parts) it is text of Billy, so a detail that only the task holds waits on a card.
- **When it cannot start.** At the Self-started Budget or the Owner Cost Limit it moves to the next reset. With no free place it moves by `jobRetryMinutes`. When a job of the goal runs, or in a [Pause of own work](own-work.md), the time is missed: it does not run later, and the next planning step sees it.
- **No message by itself.** Its answer is a [Goal Help](#the-result) as from each Goal Job.

### In the chat

- **`goals`** has the ops `plan_job`, `change_job`, and `stop_job` for the Planned Job. `list` gives each goal with its open job, its time, and its reason, or says `none`, and the last one with what came of it. A Planned Job with an `untrusted` text makes the run read outside text, also when the Owner asks only for the goals.
- **A change needs the Owner:** a message that they wrote, or a tap. After outside text, a task that is not in their words waits for a card, and code writes the reason.
- **What it keeps.** A new or changed job keeps the ids of the records and the private-text facts of the job that it replaces and of each earlier job with the same task. It also keeps the ids of the records that this Turn read, and of the records of each job that `list` showed in it. After a card, these ids come from the card, which saved them when it was made. So a Forget of a record still removes the job.
- **Undo.** Each change has a Receipt item. The undo puts the earlier job back only while nothing changed since and its time is not over ([Receipts and undo](receipts-and-undo.md)).

## The suggested watch

A Goal Job can end with one suggestion to watch a web page that will show a useful fact only later. It is the field `watch` of `finish_job`: a name, the "when" line, the URL, and a check of at most 1,200 characters. `watchSuggestionOf` (`goal-watch/watch-suggestion.ts`) and `startSuggestedWatch` (`personal-agent/watch-suggestion-press.ts`) are its two interfaces.

- **Nothing is watched before Start.** The suggestion is a `proposed` [Trigger](triggers.md) with the id of the plan, and code never checks it. The goal of the watch is the goal of the plan.
- **At most one in 7 days** for each Owner, also after a No, no answer, or a Forget. The time is in `watch_suggested_at` of the Quiet Look or of the Planned Job that started the job. The job gets the field only when the 7 days are over and fewer than 10 page watches are active, and when the Owner or a lesson did not [stop the suggestions](#what-billy-learns) for the goal. Otherwise code ignores it.
- **Dropped in silence:** a page that this job did not read with success, a link in the name or in the "when" line, an Operator secret in any field, a suggestion that was told before, a watch of the Owner with the same page or name (also an ended or a stopped one), and a check that fails on the page. The answer of the job comes as always.
- **In the Brief**, or in a message of its own as for a result. Code writes the question. Details sends the exact page, the rhythm, the last day, and what the check found, from the same Trigger version that Start activates. The 30 days start at that message.
- **Start** makes the watch `active`, and code sends one line. Then it is a normal watch, also when the goal is later paused or ended. When 10 page watches are active, Start gets a plain notice and changes nothing, and the Owner can tap again later.
- **The end of a suggestion.** No, 24 hours after the message, 7 days with no Brief, and a pause, an end, or a change of the goal or of `doneWhen` delete the Trigger. So does a No to Web Search. Before a message told it, code also deletes it when 10 page watches are active or the Owner now has a watch with the same page or name. A later tap gets a notice and starts nothing.
- **The money.** The dry run is part of the cost of the job.

## What Billy learns

Self-started help is the help of a Goal Job. It has one of three kinds: `research`, `draft`, and `watch` (a suggested watch). `lessonOf` (`goal-lesson/goal-lesson.ts`) has the rules, and `goalHelpReview` (`night-review/goal-help-review.ts`) gives the labels.

- **The labels.** The Night Review gives each told piece one label after the response window of its message: `useful`, `not_useful`, or `unclear` ([the step](schedules-and-proactivity.md#the-goal-help-step)). It is next to the Outcome Label of the message, also in a Brief.
- **New.** A kind that is new for a goal comes in the Brief only.
- **Its own message.** After one `useful` label, a later piece of this kind for this goal can be a message of its own when its time matters. The rules for [its own message](#goal-help) still decide.
- **The stop.** `notUsefulBeforeStop` (3) labels `not_useful` in a row stop this kind for this goal for `daysKindStops` (30) days from the last one. A label `unclear` and a piece with no label do not count and do not break the row. Other kinds and other goals go on. After the stop, the kind is new again.
- **What a stop does.** Code drops the kind before the choice call, so a goal with no open kind brings no call and no search for a job. Code also stops a running or waiting job of the kind and drops its help that waits for a Brief.
- **Only these two things.** A lesson never changes the number of jobs, watches, or messages, an amount of money, a tool, or the answer about the [Web Search](#the-question-before-a-web-search).
- **Nothing is stored.** Code computes the lesson from the labels and from the rules of the Owner each time.
- **The words of the Owner win.** `goals` with op `change` takes `stopHelp` and `startHelpAgain`, each a list of kinds, with the words of the Owner. The plan keeps them in `help_rules`. "Stop researching this" works at once and has no end. "You can look again" ends a stop of the Owner and a learned one, and labels from before it do not count again. Each has a Receipt item and an undo in words.
- **A stop of `research` by the Owner** also ends the Web Search of the looks for the goal, and drops a question about it that still waits for a Brief. A learned stop does neither.
- **The Owner asks why.** `goals` with op `list` gives `lastLooks`: the last three looks at the goal, each with its time and [reason](own-work.md#one-reason-for-each-wake). The model tells these facts and guesses no other reason.
- **The Owner asks.** `goals` with op `list` gives `learned`: each lesson by goal and kind with its reason, for example "The Owner did not want 3 results of this kind in a row".
- **Page text is never a lesson.** The label call sees one piece, inside the Untrusted Content marker, and can change only its label.

## The cost

The goal step, the Quiet Looks, the Goal Job, and the labels of its help are work that Billy starts, so they count toward the [Self-started Budget](schedules-and-proactivity.md#budgets) of 0.5 USD a day. The goal step and the looks stop there. A Goal Job [waits for the next local day](#the-money). A look checks the Budget and the Owner Cost Limit before each of its model runs, and not between the steps of one run. The one exception is the call that compares the help with earlier help: it checks only the Owner Cost Limit, because it finishes a look that the Budget let start, and it is one small call with no tools. So when the work call reaches the Budget, the help of that work call is not lost. The chat and its `goal_plan` calls are part of a reply and do not count.

## The measure

`pnpm control goals-report` shows if the goals help, for each Owner ([how to read it](../verification/agent.md#goals-report)). The code is in `apps/agent/src/goals-report`.

- **A request that the Owner started.** One Burst of the Owner that is not an answer to a message that Billy started. The rule is the same before and after the release.
  - A Burst counts once, however many messages it has, in the week of its first message.
  - A Burst is an answer when one of its messages is the first Owner message inside the response window of a Proactive Message, or a Channel reply to any part of one.
  - A Proactive Message is a message that Billy started: the Brief, a follow-up, coaching, a Check-in, or a goal message. A Reminder, a Scheduled Task, and a watch are not, because the Owner asked for them or started them with a tap. So the text after a Reminder is a request.
  - A tap is not a message and never counts.
- **The weeks.** Weeks of 7 days that start at the release time: two before it and four after it. The target is met when the average of the four weeks is at least 25% lower than the average of the two.
- **The useful share.** The goal messages with the Outcome Label `useful`, divided by all goal messages that have a label. `unclear` messages are in the divisor, and the report shows their number.
- **Goal Help in a Brief** has its own counts, because the Outcome belongs to the whole Brief. The message that [takes the place of the Brief](#with-no-brief) counts here too.
- **Results that wait.** The report lists each finished result that waits more than one day, with the time when it was ready and its way to the Owner now: the Brief, a Quiet Look, or none because own work is paused, the goal is muted, the goal is not active, or no Schedule can bring it. It also lists a result that code dropped after 7 days with no message since the release. It holds ids and no text.
- **The period starts again** at the release of [0152](../decisions/0152-the-brief-is-permanent.md). In production no Brief was active from 2026-11-21, so no result in a Brief could arrive. A report with an earlier release time measures a time with no way to the Owner, and its verdicts say nothing about the help.
- **Used.** The share of self-started help that the Owner used, by kind, in the 28 days after the release. The divisor is each piece that a Brief or a message told. A piece is used when its label is `useful`, or when the Owner tapped Show me, Add to calendar, or Start and its label is not `not_useful`. A piece with no answer is not used and stays in the divisor. The target is half or more.
- **Messages a day.** All Proactive Messages of the 14 days before the release and of the 28 days after it, for each day. The target is no more than before. When the 14 days before are not complete, there is no verdict.
- **The jobs next to the Budget.** The cost a day of the Goal Jobs with their Parts, next to the 0.5 USD for all work that Billy starts.
- **The cost** uses the same Usage rows and prices as the [Self-started Budget](schedules-and-proactivity.md#budgets), in local days of the Owner.
- The report has counts, costs, and times, and no Owner text.

## Forget

`forget_preview` takes `goalPlanIds`. A forgotten Profile fact takes the plans that link to it and the plans whose goal is in its text. The preview names each one. A forgotten plan takes its Goal Help, its Goal Jobs, its suggested watch, and the watch that came from it, which the preview names, and a forgotten Note takes the help that used it. The rules are in [storage-and-forget.md](storage-and-forget.md).

## Known limits

- With Web Search off, a goal about health, money, or a relationship gets no Goal Job until the Owner permits it in words, because Billy asks no question about a search. A look can still write a draft for it.
- A Routine is evidence one time for each plan. After Keep going, only an Owner message can open the question again.
- A Forget of a Profile fact finds a plan by its link or by the words of the goal in the fact. The tool text tells the model to pick a plan in other words too.
- Code compares words. The model decides if two goals in other words or languages are the same.
- The goal step sees the streak and the numbers of the week of a Routine, and no other Metric.
- The Outcome belongs to the whole Brief. So an answer to a Brief with help for two goals ends the back-off of both. The [labels](#what-billy-learns) belong to one piece.
- The help of the usual work of a look has no kind and no lesson. So a look can bring help for a goal whose `research` is stopped.
- A suggested watch comes from a research job. So a stop of `research` also ends new suggestions for the goal.
- A reply in words after the response window does not end the back-off. A late tap does, and so does a change of the plan.
- Two looks can find the same help in other words. A model compares them, and it can be wrong.
- When the look after a Yes picks no goal, the Yes is used up and no later look goes on with it.
- News is seen for all goals at the same time. A look for one goal can use up an event or a task that would help a goal that waits or is quiet.
- A Goal Job whose Work Log holds text from the web starts with outside text. So it reads a page only after a search or a page of the same job gave its URL.
- A look that starts with outside text cannot search the web and changes no plan. That is a look about a calendar event, an `untrusted` Note, or a Yes under a question with outside text, and each look at a plan with `untrusted` notes.
- The measure counts the first Owner message after a Proactive Message as an answer, also when it is about something else. The report shows the number of answers next to the requests.
- A Forget deletes goal messages and Goal Help, so the report no longer counts them, and an answer to a deleted message counts as a request.
- The choice call for a Goal Job runs in each look in which a goal with news can get one, also when it names no goal.
- A goal that a look picks for a job gets the job only. The other news of that look stays for the next look.
- Code compares a suggested watch with the others by page and by name only. It does not see that another watch covers the same fact.
- A tap on Details alone is no answer, so a Brief with no other tap or reply can count as ignored.
- One recorded run with the real model on a deployed Instance proves the path of the tool, a Goal Job, and the planning step ([the proof](../verification/agent.md#persistent-jobs-real-instance-proof)). It does not measure how well the model chooses. No recorded run shows the goal step, a suggested watch, or the labels of the help with a real model.
- A Goal Job after a Wait can name only the sources whose URLs it kept in its notepad. When the model leaves them out, code refuses the answer, and the job can end with nothing useful.

## Why

- The goal stays in the words of the Owner, so that Billy cannot change what they want.
- A plan needs no tap to start, because it changes nothing outside, the Owner reads it in the next Brief, and a stop or an undo in words ends it.
- A look compares in code first, so a day with nothing new costs nothing.
- A goal has no due time, so without a stop in code the messages about an ignored goal would never end.
- An ended plan stays, because a deleted one would come back from the same Profile fact.
