# 0084: A Turn has a time limit, with its own failure kind

Status: accepted

Date: 2026-12-02

This record defines the rule that [0034](archive/0034-architecture-review-changes.md) planned in [#186](https://github.com/kacperborowieckb/billy/issues/186). The rules of 0034 and of the [Conversation and Turns area doc](../areas/conversation-and-turns.md) stay in force.

## Decision

- **One Behavior Config value.** `turnTimeLimitMillis` is the wall-clock limit of one run of the Model Turn. The first value is 90,000 (90 seconds).
- **One deadline for every model call of the run.** The Model Turn takes the time when it starts, and gives each model call the deadline `start + turnTimeLimitMillis`. This covers the retry of a Stub reply and the model calls after an Approval answer inside the run. Time before the run (the Quiet Gap, a restart) does not count. A restarted Turn gets its own limit.
- **Code stops the model call, not the tools.** At the deadline, code aborts the running model call and its retries. A model call that starts after the deadline fails at once, before it sends a request. A tool call that is running ends under its own limit. The loop stops at the next model call. So the Turn can pass the limit by the time of one tool call. One MCP tool call can wait 30 seconds to connect, 30 to list tools, 30 to list them again after a changed wording, and 30 to run. The overrun is bounded but can be about 120 seconds.
- **Finished work stays done.** The failure carries the finished steps. The Turn keeps them and their Receipt, as after any failed model call.
- **Only a model call can reach the limit.** A tool that ends the last allowed step leaves no model call to stop, so that Turn fails with `step_limit`, as before.
- **A new failure kind: `turn_time_limit`.** The Turn ends as a failed model call with this kind, not `model_timeout`. `model_timeout` keeps its meaning: every attempt of one call passed its own limit.
- **Failure path.** The path is the one of every failed model call, with the Restart rules of the [area doc](../areas/conversation-and-turns.md#restart). A Turn that restarts sends nothing. Otherwise the drafts of the Turn are deleted and the Event is marked failed. An Owner message Turn and a Scheduled Task Turn send one notice. A Proactive Turn sends none, as for every failure. An Owner message Turn sends the honest failure text with the hint "It took too long, so a smaller request can help." A Scheduled Task Turn uses its own notice, with the same hint.
- **Records.** The Trace has the reason "The Turn reached its time limit before the model finished" as its `error`. The turn metric, the `TurnFailed` Journal Entry, and the log line carry the failure kind `turn_time_limit`.
- **Eval.** The Eval worker waits `turnTimeLimitMillis` plus a margin for a Turn, no longer the product of steps, attempts, and the attempt limit.

## Why

The limits before this record are per call: 30 seconds for each attempt, 3 attempts, and `maxToolSteps` (8) steps. The worst case is about 12 minutes in which the Owner sees only the typing signal. A separate failure kind lets the Operator tell a slow Turn from a model that never answers, and count each one.

## Rejected options

- **Reuse `model_timeout`.** The Operator could not tell "every attempt was late" from "the whole Turn was slow".
- **One limit for the whole Turn Event across restarts and resets.** It needs a stored start time and a rule for a reset in the middle. The step budget already bounds the total work of an Event.
- **Abort the whole loop, tools included.** A tool effect has no abort signal. A running tool could finish after the cleanup. Its finished call would be lost from the record, or it could create a draft after the drafts were dropped. A tool has its own limit. So the Turn limit means that the model gets no new call after the limit.

## Revisit if

- The limit ends Turns that would have finished with a good answer. Check the count of `turn_time_limit` in the Operator metric against the latency of replied Turns.
