# Background Jobs

A Read-only Background Job is built: the Owner asks for long work in the chat, Billy starts a job at once, the job runs its Job Turns in a Cloudflare Workflow, and the result comes as one message. The job can read the Notes only. Gated calls, Stop, the list of jobs, the job limits, steering, and the full Job Turn tool set come with the later tickets of #768.

The accepted design is [decision 0108](../decisions/0108-background-job.md), spec [#768](https://github.com/kacperborowieckb/billy/issues/768). Terms follow [CONTEXT.md](../../CONTEXT.md): Background Job, Job Turn, Job Turn tool set, and job notepad. The code is in `apps/agent/src/background-job`.

Each ticket of #768 adds here the rules that it builds.

## Start

- **The start tool.** `start_background_job` is a tool of the Owner message Turn only. Its call class is `Read`, and it takes no input. There is no start card.
- **The Owner must have written.** Code takes the goal from the text of the Owner's own messages of the Burst. A Burst with no such text (for example a forward alone) gets the refusal, and no job starts.
- **The start context.** Code also keeps each forwarded message of the Burst as Untrusted Content and the id of each File of the Burst. The model writes no text of the job.
- **The start Trust Level** is the Trust Level of the Burst. A Burst with a forward or an `untrusted` File starts an `untrusted` job.
- **The origin.** The start function takes an origin. The only origin is `owner_message`.
- **The reply.** The model replies in one or two sentences: what Billy will do, and that the result comes as a message. It shows no plan and no cost. The Stop button comes with [#772](https://github.com/kacperborowieckb/billy/issues/772).

## Engine

- **One Workflow.** The Workflow `BackgroundJob` (binding `BACKGROUND_JOBS`) is the first Workflow binding of an Instance. The instance id is the job id, and the payload holds only the Owner Id and the job id.
- **One Workflow step for each Job Turn.** A step that fails is retried at most 3 times. When the retries end, a last step ends the job as failed.
- **The model runs in the Workflow step.** The Personal Agent serves the job through one `RpcTarget` (`backgroundJobs()`). `openJobTurn` gives the fixed context, the [Tool Host](approvals-and-trust.md#the-tool-host) of the Job Turn, and a target that records Usage and finishes the Job Turn. Each tool call runs in the Personal Agent.
- **A checkpoint for each step number.** Code saves the notepad or the result of a step once. A retried step whose checkpoint is saved runs no model call again.
- **An ended job gets nothing.** The Tool Host of a job that ended or was forgotten gives no tools and refuses each call. Only the Usage row of a model call that already ran is still recorded.
- **The engine does not know the tools.** `jobTurnToolsOf` gives the Job Turn tool set.

## Job Turn

- **Tool set.** `search_notes`, `list_linked_notes`, and `list_open_loops`, and two outcome tools: `keep_working` (the new notepad) and `finish_job` (the result). A step that ends with no outcome tool fails and is retried.
- **Fixed context.** The system text of a Job Turn, the Owner Context Block, and one message with the step number, the current time, the goal, the forwards, the File ids, and the job notepad. There is no history.
- **Job notepad.** The model rewrites it in full at each `keep_working`. Its limit is `jobNotepadMaxCharacters` (first value 4000).
- **Limits of one Job Turn.** `jobTurnMaxToolSteps` (20) and `jobTurnTimeLimitMillis` (5 minutes) in the Behavior Config.
- **Usage.** Each model step writes a Usage row under the Model Task `background_job`, with the Event id `<job id>:<step number>`. The Owner Cost Limit counts it.
- **Cost check.** Before each Job Turn, code checks the Owner Cost Limit. At a reached window, the Workflow sleeps until the reset and sends nothing.
- **Trace.** Each Job Turn writes a Trace with the task `job_turn`, the job id, and the step number, under the Event id `<job id>:<step number>`. The Trace keeps the full request, because the context is small.

## Trust

- **One Trust Level for the job.** The job row keeps the Trust Level, whether the job got `untrusted` File text, and its Source Connections. Code reads the results of each model step into them and never lowers them. So a job that read one `untrusted` Note stays `untrusted` in each later Job Turn.
- **No Owner words.** A Job Turn has no Owner words, so no Grant covers its calls.

## Messages

- **One result message.** The result of `finish_job` waits in `background_job_messages` and is sent to the primary Channel. There are no progress messages.
- **A failed job** sends one message: the goal, the number of steps that it did, and that it has no result. It says that it changed nothing.
- **Only Quiet Hours hold a job message.** In Quiet Hours, code moves the send time to the end of the Quiet Hours. The gate does not check a Mute, a Brief, or a Budget.
- **Write-back.** A sent message gets a `write_back` row in the Conversation, marked `[Background Job, <local time>]`, with the Trust Level of the job.
- **A failed send** tries again after 5 minutes.

## Storage and Forget

- **The job row** (`background_jobs`): job id, Owner Id, origin, status (`running`, `done`, `failed`, `forgotten`), Workflow instance id, start Event id, start context, trust facts, notepad, steps done, and times. When a job ends, code clears its start context and notepad.
- **Delete at the end.** Code deletes the Workflow instance `endedJobInstanceDeleteDelayMillis` (1 minute) after the job ends, so the last step can return first. The alarm tries again until the delete succeeds.
- **Forget of the Owner.** `forgetEveryBackgroundJob` marks every job `forgotten` and records the step "stop and delete the background jobs" in `forget_runs`. The step deletes each instance (which stops a running job), each job row, and each waiting message. Forget-me for the account calls it when Forget-me is built.
- **Manifest.** `background_jobs`, `background_job_messages`, and the binding `BACKGROUND_JOBS` have entries ([Storage and Forget](storage-and-forget.md)).

## Known limits

- A Forget of picked items does not reach a running job yet. Its notepad can hold text of a forgotten Note until the job ends. Recording the records that a job read is a later ticket.
- A crash while a message is sent leaves it in the state `sending`, and code does not send it again.
- The local Workflow engine logs "Aborting engine: User called delete" for each delete in tests. This is not an error.

## Why

- Long work must not block the chat, and a Workflow keeps checkpoints and waits with no compute ([0008](../decisions/0008-workers-paid-plan.md), [0108](../decisions/0108-background-job.md)).
