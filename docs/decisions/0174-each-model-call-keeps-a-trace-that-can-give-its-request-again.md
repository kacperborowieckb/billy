# 0174: Each model call keeps a Trace that can give its request again

Status: accepted

Date: 2026-12-29

Issue [#1336](https://github.com/kacperborowieckb/billy/issues/1336), of spec [#1333](https://github.com/kacperborowieckb/billy/issues/1333). The repository owner agreed on the spec. The mark **(chosen in this record)** shows a rule that the spec does not say. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Conversation and Turns](../areas/conversation-and-turns.md#billy-lab).

Before this record, only the first request of a chat Turn, a Scheduled Task, a Trigger Turn, and a Proactive Turn could be built again. The text that the model wrote between its tool calls was lost.

## Decision

1. **Each model call keeps a Trace that can give its request again**, all the time and not only while somebody looks. This record does it for Job Turns, Parts, and the later steps of each Turn. The Night Review, the Quiet Looks, and the helper calls follow in [#1337](https://github.com/kacperborowieckb/billy/issues/1337).
2. **The Trace keeps what the model wrote in each step** (chosen in this record): the messages of the step, with text and reasoning, in `trace_step_responses`. The request of step n is the first request plus the responses of the steps before it. So no request is stored two times.
3. **A tool input or a result that the tool call of the Trace holds is not stored again** (chosen in this record). The response has a mark in its place, and the read puts the value back.
4. **A Job Turn and a Part share their system text and tool definitions** in `trace_request_parts`, under the Model Task `background_job`. Their messages, with the owner context, stay in the record (chosen in this record). So a Forget finds an id in them and deletes the whole Trace, as before.
5. **The responses are in their own table, because the Trace record accepts no change** (chosen in this record). A Forget of a Profile entry removes the responses of each Trace that had the entry in its Owner Context Block, because the model can repeat it with no id. The Lab marks them as removed.
6. **The rules of the Trace stay.** Secrets and Contact Details become a mark before the write. A web result, a page text, and a search query are not kept. Retention deletes the responses with their Trace.

## Reasons

- Most work that needs tuning happens while nobody watches: at night, in jobs, and in Quiet Looks.
- The compare test proves the rule: it compares each request that the provider got with the one that the Trace gives.

## Rejected options

- **Keep the requests only while the Lab is open.** It misses each night.
- **Store each request in full.** Each step repeats all the text before it.
- **Keep the responses in the Trace record.** The record cannot be changed, so a Forget of a Profile entry could only delete the Traces of most Turns.

## Known limits

- A later request of a run that read the web has a mark, because the web result is not kept.
- A Trace from before this record has no responses, and its steps have the mark "not kept".
- A Forget of a Note finds a step text through an id in its Turn. A later Turn that repeats the words of the Note with no id keeps them, as its stored reply does.

## Review when

- The size of the Traces becomes a cost or a limit of the storage.

## Rollback

Deploy the earlier code. It ignores the new table and still reads the Traces of the chat. It cannot read the request of a Job Turn that this code wrote, so do not go back while those Traces are needed. The migration has no way back.
