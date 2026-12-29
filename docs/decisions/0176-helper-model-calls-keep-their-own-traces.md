# 0176: Helper model calls keep their own Traces

Status: accepted

Date: 2026-12-29

Issue [#1337](https://github.com/kacperborowieckb/billy/issues/1337), of spec [#1333](https://github.com/kacperborowieckb/billy/issues/1333). The repository owner agreed on the spec and on [0174](0174-each-model-call-keeps-a-trace-that-can-give-its-request-again.md), which says that each model call keeps a Trace. The worker of the issue chose the rules below. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Conversation and Turns](../areas/conversation-and-turns.md#traces-and-retention).

A **helper model call** is a model call that is not a step of a chat Turn, a Job Turn, or a Part: the Night Review, the Quiet Looks, the goal planning, the Reminder check, the look at a page, the Browser Task, the Compaction, Auto-review, the style writer, and the text of a document. Before this record, no helper model call kept its request.

## Decision

1. **The Model Gateway keeps a Trace of each call.** A caller that writes its own Trace says so (`isTracedByCaller`). So a new kind of call is covered with no work. The call that reads a document runs outside the Model Gateway and gives its Trace to the same `ModelCallKeeper`.
2. **The Traces are in their own table, `model_call_traces`.** A row of `turn_traces` accepts no change, and code reads it as one record for each Event. Helper calls need a Forget that empties a row, and one Event can have many of them. The system text and the tool definitions are shared versions in `trace_request_parts`.
3. **A Trace is kept also for a call that failed or that code stopped.** A call that was never sent has none.
4. **The work goes on when the Trace cannot be stored.** Code writes one warning with the Model Task and the kind of the failure, and no content. The write is one local transaction after the answer. It uses no network.
5. **Each Forget removes the content of all helper calls.** Their input is text with short aliases, or a text that a model wrote, so no id shows which call had the forgotten fact. The run stays, with the mark `removed_by_forget`. The rows of a forgotten Turn are deleted. A call that runs during a Forget keeps no content.
6. **The bytes of a file or a picture are not kept.** A text with the type, the size, and the hash is in their place, and the Lab shows the mark `file_left_out`.
7. **A Browser Task keeps no goal, no address, no page text, and no typed value**, as [0111](0111-page-read-and-found-url.md) and the [rules of the browser](../areas/browser.md) say for each record. The Lab shows the fixed text of the request with the mark `redacted`.
8. **The Trace keeps the output limit of a call, and if its messages are read only one time.** So a [try](0175-a-try-runs-no-tool.md) sends them too.
9. **The other rules of the Trace stay.** A web query in the chat of a Compaction, or in a call that Auto-review reads, becomes a mark. Secrets and Contact Details become a mark before the write, and the retention step deletes the rows after the same period.

## Rejected options

- **Rows in `turn_traces`.** A Forget could only delete them, and the code that finds an Event with no Trace would change its answer.
- **Write the Trace after the work, in the background.** The Durable Object can stop before the write, and a failed call would have no Trace.
- **Find the forgotten fact by its words.** A paraphrase stays, and the Owner would not know it.
- **Keep the page text of a Browser Task for the Lab.** A page can show private data of the Owner, and the rule for each record says no.

## Known limits

- A Forget removes the content of helper calls that did not have the forgotten fact.
- The request of a Browser Task cannot be run again from its Trace.
- The transcription of a voice message has no Trace. It gets no text from code.
- A Quiet Look or a Night Review from before this record has no helper calls in the Lab.

## Review when

- The size of the Traces becomes a cost or a limit of the storage.

## Rollback

Deploy the earlier code. It ignores the new table, and the rows stay until the Owner is deleted, also after a Forget. So when you go back for more than a short time, deploy a change that empties the table. The migration has no way back.
