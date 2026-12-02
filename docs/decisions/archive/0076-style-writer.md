# 0076: The style writer learns style rules from the Owner's own messages

Status: superseded by the [Identity and voice area doc](../../areas/identity-and-voice.md)

Date: 2026-12-01

Issue [#458](https://github.com/kacperborowieckb/billy/issues/458), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). It resolves [#444](https://github.com/kacperborowieckb/billy/issues/444). This record supersedes these rules. All other rules of the named records stay in force.

- [0068](0068-billy-identity.md), "Decision", "Three layers": the rule that Billy adds no Learned Style Rule in an `untrusted` Turn.
- [0068](0068-billy-identity.md), "Learned Style Rules": "Source" (the tool `update_profile` takes the source of each entry), "Where code lets Billy add one", "An Owner who states the rule owns it" (how it happens), "Cap" (where code checks it and what the model does at the cap), and "When to add one". The column `source`, the number of the cap, and "Conflicts" stay.
- [0068](0068-billy-identity.md), "Rejected options": the words "with no rule from an `untrusted` Turn". "Known limits": the first two entries. "Revisit if": the entry about Owners who get no Learned Style Rules.
- [0039](0039-auto-review.md): Auto-review does not check the signal tool.
- [0062](0062-local-changes-as-actions.md): a change of a style rule cannot be an action of a Choice.
- [0071](0071-receipts.md): a Receipt has one more case of item, `saved`, in every run.

## Decision

### The chat model writes no style rule

- `update_profile` writes facts only. It refuses each add and each removal of a `style_rule` entry, in every Turn and as an action of a Choice. The reason names the signal tool. Its input has no source: each entry that it adds has the source `owner`.
- The signal tool is `learn_style`. It takes no input, so it carries one bit. The chat model calls it when the Owner corrects the style, says "less of this" about the style, states a style rule, or asks to drop or change one, and when the model sees a repeated pattern.
- It runs in every Owner message Turn, also in an `untrusted` one, with no Auto-review and no Approval. A tool declares that it writes only from the Owner's own words (`writesOnlyFromOwnerWords`), and the gate runs such a `change` call in every Trust Level. The gate no longer has a refusal that depends on the Trust Level.
- Only the main Conversation has it. A Side Session does not get it, and it cannot be an action of a Choice. In the reply Turn after a tap it refuses with a reason.
- The refusal limit of Auto-review stops it, as it stops each other change.

### The style writer

- Code runs the style writer inside the signal call, so its result is a recorded call of the run, before the Delivery of the Turn. It is the Model Task `style_writer`, with its own row in the Model Route table (`primary` in this repository). Its tokens are in Usage under that task.
- **Input.** One JSON message and fixed instructions, with no tools:
  - the newest own-words messages of the Owner from the Inbox, up to the newest message of the Turn, at most `styleWriterRecentOwnerMessages` (10), never a forwarded text, with the Operator secrets redacted. Each says if it is part of the current Burst;
  - facts that code computes about the reply that Billy sent to those messages: its characters, its non-empty lines, its emoji, and the names of the tools that the Turn called. A local name is a name of the tool set of the Turn. A name of a connected service is `<catalog id>.<tool>`, only for a tool of the MCP Catalog;
  - the style rules of the Profile with their ids and sources.
- It never gets a tool result, a Note, text of a model that is a reply or a step, or the Summary. So its run is `owner` by construction.
- With no own-words message at all, code makes no call.
- **Output.** Schema decodes one JSON answer: at most 3 changes, each an `add`, a `replace` of a rule by its id, or a `remove`. A rule is one line of at most 200 characters with the source `owner` or `agent`.
- **Apply.** Code applies the changes of one answer in one transaction, in order. It saves nothing when a change names no style rule, when a change replaces a rule of the source `owner` with a rule of the source `agent`, when the result has more Learned Style Rules than `maxLearnedStyleRules` allows, or when the Profile gets larger than `maxProfileCharacters`. A replacement at the cap is therefore possible. An add of the source `owner` with the text of a Learned Style Rule moves that rule to the Owner.
- **Failure.** A failed call, an answer after `styleWriterTimeoutMillis` (45 seconds), and an answer that the Schema refuses save nothing.
- **Limit.** At most `styleWriterMaxRunsPerDay` (10) runs for one Owner in one local day. Code records the Journal Entry `StyleWriterStarted` before each call and counts these Entries. Over the limit, code makes no call.
- **Once for each request.** Signal calls of one Turn run one after the other. A second call with the same newest message returns `already_ran` and makes no run. After a Restart that brought a new message, the signal can run again.

### Receipt and metric

- A change of a rule of the source `agent` is a Receipt item of the case `saved`: "New habit: ...", "Changed habit: ...", or "Dropped habit: ...". A rule of the source `owner` gets none.
- A run that saved nothing because of a failure, a refused answer, or the daily limit is a `not_done` item: "Not done: 1 save of a habit". The signal in a Turn that cannot use it, and a signal that the gate stopped, give the same line.
- At the refusal limit, a call that saved only habits has its habit lines and no "Done" line. A call that saved a rule of the Owner also gets "Done: 1 save of a habit". A call that changed nothing gets no item.
- The Owner line quotes the rule. The row for the model holds only entry ids.
- Code records one Operator metric data point of the kind `style_writer_run` for each run, with the result (`saved`, `no_change`, or the cause), the Owner Id, the Event, and the tool name.

## Why

- A Learned Style Rule is text that later Turns obey. The chat model reads outside text, so it cannot write that text in an `untrusted` Turn, and the main Conversation stays `untrusted` ([0038](0038-conversation-tool-history.md)). A model that reads only the Owner's own messages cannot be steered by outside text, so it can write the rule in every Conversation.
- The signal has no input, so the chat model cannot pass text to the writer.
- The result of the writer is the recorded result of the signal call. So the Receipt stays a function of the recorded calls ([0071](0071-receipts.md)), recovery after a reset reads it from Turn progress, and no new table is necessary.
- All changes of one answer are saved or none. Part of an answer could remove a rule and drop its replacement.

## Rejected options

- **The chat model writes the rule and Auto-review checks it.** The reviewer answers if the Owner asked. A habit is never asked for in words.
- **A run after the model run, outside a tool call.** It needs a second store for the result, and a second path for the Receipt and for recovery. The chat model would also not know what changed.
- **A pass each day with no signal.** It is out of scope of the spec.
- **The writer gets the replies of Billy.** The text of a reply can repeat outside text. Code facts hold no text.

## Known limits

- All tests use a scripted model. They do not show when a real model sends the signal, or which rules a real writer writes. The Eval Cases and a fixed set come with [#463](https://github.com/kacperborowieckb/billy/issues/463). A real model run needs the approval of the repository owner ([0037](../0037-agent-merge-and-automations.md)).
- Code cannot prove that a rule of the source `owner` is one that the Owner stated, or that the Owner asked to drop a rule of the source `owner`. Such a change gets no Receipt item.
- Only the instructions keep a rule about style and conduct. Code checks its length and that it is one line.
- A text of another person that the Owner pastes as an own message reaches the writer as own words.
- A rule that was stored before this record can hold words of the chat model. The writer reads the current rules.
- The reply facts cover the answers to Owner messages only. A correction after a Brief or a Scheduled Task has no facts of that message. The tool names of a Turn go away when Compaction rows are deleted.
- The Delivery of a Turn with the signal waits for the writer.
- The rules are saved before the message is sent. When the Channel refuses the message, the change stays and the Owner gets no line, as for each other Receipt ([0071](0071-receipts.md)).
- A run whose changes code could not store writes no metric data point. The message has the "not done" line.
- A run that a reset stopped counts toward the daily limit.
- When the chat model calls `update_profile` for a style rule, the message has the line "Not done: 1 change to the Profile", also when the signal then saves the rule.
- The fixed set of Auto-review ([0039](0039-auto-review.md)) still holds cases that add a style rule with `update_profile`. They test the reviewer on a call that the tool now refuses.

## Rollback

No migration and no change of a stored row.

- An Operator who sets an own `MODEL_ROUTES` must add the row `style_writer` before this version runs. With no row, each Turn fails with a configuration error.
- The system text and the tool definitions change, so the first Turn of each Owner after the deploy is a planned miss.
- A Pending Approval of before that adds or removes a style rule with `update_profile` fails at the tap and changes nothing.
- A version before this record cannot decode the Journal Entry `StyleWriterStarted`, a Usage row of the task `style_writer`, or a Receipt item of the case `saved` of a run that is not settled. So after a style writer run, prefer a fix forward.

## Revisit if

- Replies show that Billy sends the signal too often, too seldom, or for a topic and not for the style.
- The writer gives rules the source `owner` that the Owner did not state.
- Owners reach the daily limit.
