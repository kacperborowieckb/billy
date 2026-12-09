# 0108: A Background Job is a Workflow of Job Turns, and each change that it proposes waits for the Owner

Status: accepted

Date: 2026-12-09

Issue [#769](https://github.com/kacperborowieckb/billy/issues/769), spec [#768](https://github.com/kacperborowieckb/billy/issues/768), umbrella [#565](https://github.com/kacperborowieckb/billy/issues/565) (phase 3). The repository owner grilled the spec on 2026-12-09. Terms follow [CONTEXT.md](../../CONTEXT.md).

This record has no code. Its rules are accepted but not true in code until the tickets of #768 are built. [Background Jobs](../areas/background-jobs.md) says which rules are built.

It follows [0008](0008-workers-paid-plan.md) (long work stays on Workflows), [0089](0089-forget-contract-and-storage-manifest.md) (storage manifest and Forget), [0090](0090-owner-cost-limit.md) (Owner Cost Limit), [0104](0104-grants.md) (Grants), [0106](0106-file-intake.md) (Files), and [0107](0107-code-mode-and-read-only-compute.md) (code mode and the Call Runner). The section [What this changes in earlier records](#what-this-changes-in-earlier-records) names each rule that it changes. Records up to 0107 call a Background Job a Helper.

## Facts that the decision uses

- A chat Turn stops at 90 s and 8 tool steps, File extraction stops at 30 pages, and a Script cannot call a model. So Billy cannot read a long PDF overnight, do long research, or make a monthly report.
- Work of that length inside the Personal Agent would block the chat while it runs.
- Cloudflare Workflows on Workers Paid (docs, read on 2026-12-09): 30 s CPU for each step (up to 5 min), 1 MiB for each step result, 1 GB of state for each instance, and 7 days of default retention of a completed instance. `waitForEvent` has a default timeout of 24 hours, so a longer wait sets its own timeout.
- `instance.delete()` of the Workflows API deletes an instance and its stored state, and stops a running instance. 0107 did not know this.

## Decision

**Code drives the job, each step is one model run, and the Owner decides every change.**

### 1. Terms

- **Background Job**: durable long work for one Owner that runs outside the chat as a Cloudflare Workflow and gives back one result.
- **Job Turn**: one step of a Background Job: a model run, a new Turn kind with its own system text and the Job Turn tool set.
- **Job Turn tool set**: the tools of a Job Turn.
- **Job notepad**: a text of limited size that the model rewrites at each Job Turn, to carry what it knows to the next one.

### 2. Engine

- **A Workflow.** This is the first Workflow binding of an Instance. Its payload holds the Owner Id and the job id.
- **Model calls run in a Workflow step**, so the Personal Agent is not blocked by them.
- **Owner data stays with the Personal Agent.** Each read of Owner data and each tool call goes to the Personal Agent by RPC. The gate and the Call Runner stay the only path of a gated call. A job adds no write path. A Script of a job runs in the Personal Agent, as each other tool does.
- **No fixed plan.** Each Job Turn decides the next step, and code saves a checkpoint after each step. The job ends when a Job Turn returns a result, or when a limit, Stop, failure, or Forget ends it.
- **The engine does not know which tools a step uses.** A new Connection kind adds tools to the Job Turn tool set and does not change the engine.
- **An ended job gets nothing.** The Personal Agent refuses each call of a job that ended, was stopped, or was forgotten, also a call of a Job Turn that is still running. The one exception is the Usage row of a model call that already ran.

### 3. Job Turn

- **Tool set at the start:** Recall and queries, `run_script`, `search_web`, MCP reads, and a read of a File extract by page range. The set holds no tool that starts a job.
- **Change tools.** The set also holds the tools with which a job proposes a change. The first are the local tools of Schedules (Reminders) and Notes. A job proposes a change with such a call, of the model or as a Script Intent. The set holds no MCP call that is not `Read`, and no tool that connects or disconnects a service or starts a Forget. A job makes no Server Question: the model gets a fixed reason, as in a Side Session.
- **A fixed context, not a history.** Each Job Turn starts with its system text, its tool set, the Owner Context Block, and:
  - the goal, in the Owner's words;
  - the steering messages of the Owner;
  - the job notepad;
  - the outcomes of earlier calls.
- **Large text goes into a File.** The notepad keeps only its id.
- **A read by page range** takes a PDF that is over the 30 pages of one File extract. It uses the File extractor, checks the Owner Cost Limit before the extraction, and writes Usage as `file_extract`. Its text has the Trust Level and the File text rules of the File.
- **Limits of one Job Turn** are Behavior Config values that are larger than those of a chat Turn. First values: 5 min and 20 tool steps. A job can have many Job Turns.

### 4. Start

- **Only the Owner message Turn has the start tool.** There is no start card, and the job starts at once. The start call changes no Owner record and sends nothing outside, so its call class is `Read`.
- **The reply** says what Billy will do and when, and it has a Stop button. It shows no plan and no money.
- **The goal.** Code takes the goal from the text of the Owner's own messages. Each other text that the start Turn gives to the job, for example a brief that the model writes, carries the Trust Level, the outside text, the File text, and the Source Connections of the start Turn. So a start cannot make outside text clean.
- **An origin.** The start function takes an origin (`owner_message` now), so a later Trigger can call it. A job that a Trigger or a Schedule of the model starts needs its own consent rule in a later record.
- **At most 3 running jobs** for each Owner. A job that waits counts. A request for a fourth gets a plain refusal.

### 5. Trust and the gate

- **One Trust Level for the whole job.** Code sets it as for a Turn. It becomes `untrusted` after the first Untrusted Content and never goes back to `owner`.
- **For the gate, all Job Turns of a job are one run.** The facts that a Turn collects stay with the job: that it read outside text, that it got `untrusted` File text, and its Source Connections. So the notepad cannot carry outside text past the source rule or the File text rules.
- **A Job Turn has no Owner words.** So no Grant covers a job call, a call that stores a Standing Instruction is refused, each value is `Outside`, and Auto-review makes no model call and answers `ask`. This holds for every job, also one with the Trust Level `owner`.
- **A steering message** enters the next Job Turn with the Trust Level `owner`. It is not consent: it gives no Owner words to the gate.
- **Every call that is not `Read` or `Blocked` waits for a tap**, also an `Undoable` one. The refusals of the gate come first. The rule reads one fact of the run, not a tool name ([0103](0103-no-tool-exceptions-in-the-gate.md)).
- **A `Read` call follows the gate as in each run.** The source rule and the rules of [0106](0106-file-intake.md) section 4 apply unchanged, so a read that sends data outside can wait for a tap too.

### 6. Cards and waits

- **A Batch.** The calls of one Job Turn that wait join a Batch ([0087](0087-batch-one-approval-for-the-waiting-calls-of-one-run.md)). More calls than one Batch holds make more cards.
- **A job card starts no reply Turn.** An approved call runs on the approved path of the Call Runner. A Reject sends no text.
- **A job that has more work waits.** Code sends the card and parks the Workflow with `waitForEvent`. A job that waits uses no compute. The next Job Turn gets the outcome of each call: done, failed, not confirmed, rejected, or `expired`.
- **A job that has its result does not wait.** When the Job Turn that returns the result has calls that wait, the one result message holds the card, and the job ends. A tap runs the calls with no model call, and the card shows each outcome.
- **Expiry.** A job card expires after 7 days, not after the default 24 hours. The reminder before the expiry applies. At the expiry of the card of a waiting job, the next Job Turn gets `expired`, finishes with what it has, and says which call did not run.

### 7. Cost and limits

- **Code sets the cost cap, the step limit, and the latest end time** of each job from the Behavior Config. The model does not set them. A wait for the Owner or for a reset of the Owner Cost Limit does not count against the latest end time.
- **Usage.** Each Job Turn writes Usage rows under the new Model Task `background_job`. The Owner Cost Limit counts them, and code checks it before each Job Turn.
- **At a job limit** the job pauses and loses nothing. Billy sends one message: "This is taking longer than I planned. Keep going?" with the buttons "Keep going" and "Stop". Each tap on "Keep going" gives one more allowance of the same size.
- **At the Owner Cost Limit** the job waits for the reset and sends no message.
- No message to the Owner names an amount.

### 8. Talking to the Owner

- **The result is one Proactive Message** through the proactive gate. It can have one File and the card of section 6. There are no progress messages.
- **Quiet Hours hold each message that a job sends**: the result, a card, "Keep going?", and the failure message. The send Budget, a Mute, and a fold into the Brief do not apply, because the Owner asked for the work.
- **The Conversation** gets a Write-back with the Trust Level of the job.
- **The result File.** Code saves the full result as a File with the Trust Level of the job. Under the Stub rules, a later Turn sees only a Stub of an `untrusted` result. The File lets a later Turn read it again on purpose, and the usual taint applies then.
- **`list_background_jobs`** is a `Read` tool of the Owner message Turn.
- **`message_background_job`** is a `Read` tool of the Owner message Turn. The model picks the job. Code passes the text of the Owner's own messages of the Burst, never text of the model, and a Burst with no Owner words passes nothing. The next Job Turn reads it.

### 9. Stop and failure

- **A Workflow step that fails is retried at most 3 times.**
- **No call twice.** Each gated call has an idempotency key made of the job id, the step number, and the call number. A retried step reads the recorded calls, as a Turn does after a reset, and never drafts or runs a recorded key again. A call that is in flight at a crash is `unconfirmed`, as for each approved call.
- **Stop** is a button of the Owner. It ends the job at its next checkpoint, cancels its open cards, and sends no partial result.
- **A failed job** sends one short message that says what it did and did not finish.

### 10. Storage, Forget, and Trace

- **The job row.** The Personal Agent keeps one row for each job: the job id, the Owner Id, the origin, the status, and the Workflow instance id.
- **A step result can hold Owner content.** The Workflow state is a store of the storage manifest, as is each other place that keeps job content. Each has a Forget step, a reference scan, and a deletion test in the PR that adds it.
- **Delete at the end.** When a job ends, code calls `instance.delete()` at once. The state does not wait for the retention period.
- **Forget** of a job, of the Owner, or of a record that a job read stops the running job and deletes its instance, through an idempotent step in `forget_runs`. For this, the Personal Agent records which records each job read.
- **Result Files** follow the Forget of Files, and a File that a job made records the Files whose text it holds.
- **Trace.** Each Job Turn writes a Trace keyed by the job id and the step number, like each Turn.

### 11. Order of the tickets

This record ([#769](https://github.com/kacperborowieckb/billy/issues/769)); a model Turn with tools by RPC, with no change of behavior ([#770](https://github.com/kacperborowieckb/billy/issues/770)); a Read-only job end to end ([#771](https://github.com/kacperborowieckb/billy/issues/771)); Stop, list, and the limit of 3 ([#772](https://github.com/kacperborowieckb/billy/issues/772)); gated calls and the resume ([#773](https://github.com/kacperborowieckb/billy/issues/773)); job limits and "Keep going?" ([#774](https://github.com/kacperborowieckb/billy/issues/774)); steering ([#775](https://github.com/kacperborowieckb/billy/issues/775)); the full tool set and Files ([#776](https://github.com/kacperborowieckb/billy/issues/776)); proof in a real Instance and smoke Evals ([#777](https://github.com/kacperborowieckb/billy/issues/777)).

## What this changes in earlier records

- [0107](0107-code-mode-and-read-only-compute.md): supersedes two rules in part.
  - "Each step runs one Script and gives its Intents to the Call Runner" (section 3, step 3) becomes: each step is one Job Turn, which can run Scripts. So the Job Turn has `run_script` too, not only the Owner message Turn (section 6). Its Intents go through the Call Runner as before.
  - "Until known, a step result keeps only ids" (Known limits) is removed, because `instance.delete()` deletes the instance and its stored state.
- [0102](0102-gate-decides-by-value-source.md): supersedes in part. In a job, an `Undoable` call waits for a tap.
- [0087](0087-batch-one-approval-for-the-waiting-calls-of-one-run.md) and [0100](0100-reminder-before-a-card-expires.md): adds the calls of a Job Turn to the runs that make a Batch, with an expiry of 7 days and no reply Turn.
- [0106](0106-file-intake.md): adds Files that code makes from the text of a job, which its section 9 left out, and the read of a PDF by page range. The model still sets no field of a File.
- [0090](0090-owner-cost-limit.md): adds a check before each Job Turn. At a reached window the job waits. The windows and the defaults stay.
- [0089](0089-forget-contract-and-storage-manifest.md), [0104](0104-grants.md), and [0008](0008-workers-paid-plan.md): no rule changes.

## Why

- **A Workflow** keeps a checkpoint of each step, retries a failed step, and waits for days with no compute. The Personal Agent stays free for the chat.
- **A model run for each step** can react to what the step before found. A long PDF and research have no plan that code or one Script can write at the start.
- **A fixed context** keeps the cost of a Job Turn flat, however many steps came before.
- **A tap for every change.** A job reads long text of other people, and nobody watches it. It has no new words of the Owner, so it has no consent for a change. One Batch card keeps the cost of this to one tap.
- **No start card.** A job changes nothing without a tap and has hard limits, so a card before it would protect nothing that the Owner can judge.
- **Hidden limits.** The Owner wants the thing done and does not want to read amounts. Code bounds the cost, and asks only when the work takes longer.

## Rejected options

- **The job inside the Personal Agent** (alarms and Turns). It blocks the chat, or needs its own checkpoint, retry, and wait logic that Workflows have.
- **One Script for each step** (the first plan of 0107). A Script cannot call a model, so it cannot read, judge, and choose the next step.
- **A plan at the start that code runs.** The next step often depends on what the last one found.
- **A growing history for each job.** The cost grows with each step, and old outside text stays in each request.
- **A start card with the plan and the price.** The Owner did not want to approve plans or read amounts.
- **Grants in a job.** A Grant is for a send that the Owner asked for now. A job runs hours later from text that the Owner has not read.
- **Only ids in a step result.** It was a way to be able to forget. `instance.delete()` gives that, and the ids rule would need a store of job content in the Personal Agent for the same text.
- **Sub-jobs and parallel steps.** No use needs them yet, and each one multiplies the cost and the state to forget.

## Known limits

- A job whose context holds outside text asks for a tap before the first call that sends data to a new destination, for example the first web search after a read of mail. A job that got `untrusted` File text asks for each web search.
- The Owner can stop a job only with a button, not with words.
- A step that already runs when the Owner taps Stop spends its cost.
- The Owner Cost Limit is soft by at most the cost of one Job Turn, which is larger than a chat Turn.
- A read of a PDF by page range is for PDFs under the 20 MB of a File.
- The durable resume after 7 days is proved only with a test clock, not with a real wait.

## Verification

Each ticket adds the checks of its part and runs `pnpm verify`. [The agent guide](../verification/agent.md#background-jobs-later-tickets) lists them. The highest risks are a gated call that runs twice and a gated call that runs with no tap.

## Rollback

No code depends on this record yet. A rollback before the first code replaces this record with a new one. After the first job store and the Workflow binding exist, a rollback needs each running job stopped and deleted, a migration, and a Forget path for each store that stays.

## Revisit if

- Owners find the taps of jobs too many, and a test shows a narrower rule that keeps injected text out.
- A Trigger or a Schedule of the model needs to start a job.
- A fixed context loses facts that a real job needs.
- Cloudflare changes the limits, the price, or `instance.delete()` of Workflows.
