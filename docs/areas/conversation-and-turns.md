# Conversation and Turns

The current rules for how Billy takes in Owner messages, runs a Turn, delivers one outcome, and keeps the Conversation that later Turns read. Terms follow [CONTEXT.md](../../CONTEXT.md). What an `untrusted` Turn can do is in [approvals-and-trust.md](approvals-and-trust.md). Schedules, the Brief, and Proactive Messages are in [schedules-and-proactivity.md](schedules-and-proactivity.md).

The design of the [Night Review](schedules-and-proactivity.md#night-review) is [decision 0114](../decisions/0114-night-review.md). The rules of its parts are in the docs that the table of that section names.

## Channels

The rules of the Channel seam ([0092](../decisions/0092-mobile-channel.md)). One Owner can use several Channels, and all of them share one Conversation.

- **The Channel comes from the Event.** An Owner message Turn sends in the Channel of its Turn Event. The handling of an `ApprovalAnswered` Event and its reply Turn send in the Channel of that Event. The Turn services hold one adapter for each Channel (`Channels`), and code gives each Turn the adapter of its Channel.
- **Primary Channel.** A Scheduled Task run, a Reminder, the Brief, a follow-up, and the "Connected" message of an MCP Connection go to the Primary Channel, an Owner Preference (`primary_channel`). The default is Telegram when the Owner has a Telegram Owner Channel Conversation. An Owner with no Telegram conversation and an app conversation (for example an Owner with only the app) gets the app by default, so these messages stay in the Display transcript. With no conversation at all, the default stays Telegram. No tool changes it yet.
- **An Owner Channel Conversation for each Channel.** The table `owner_channel_conversations` holds one record for each Channel, keyed by the Channel. A send with no message to reply to goes to the record of the Channel that it sends to.
- **Channel names.** The Event schema and the Channel Identity accept the Channels `telegram` and `app`. The `app` adapter is the Mobile Channel (`channels/app`): an `app` Event comes from the device socket, not from an Edge route ([Mobile Channel](mobile-channel.md#text-chat)).
- Core code has no Telegram literal and no Telegram text. They stay in the channels module: the Telegram adapter (`channels/telegram`), the list of Channel names, and the wiring of the adapters. The Edge routes of Telegram also name it.

## Inbox and Burst

- Each Event enters the Inbox. The router drops a duplicate webhook retry. It puts Owner messages and `ApprovalAnswered` Events before `ScheduleFired` Events.
- An Owner message does not start a Turn at once. The Personal Agent stores the Event and sets its alarm to the Quiet Gap after the newest pending Owner message. A new Owner message moves the alarm.
- **Quiet Gap.** `burstQuietMillis` is 2,500 ms. The Turn starts when the gap passes with no new Owner message.
- **Maximum wait.** The Turn starts no later than `burstMaxWaitMillis` (10,000 ms) after the first message of the Burst.
- **One alarm.** The Personal Agent has one alarm. Code arms it at the earliest of the Schedule instants and the instant when a pending Burst is due. A Schedule that is due during the gap fires on time.
- **One Channel for each Burst.** A Burst holds the Owner messages of one Channel. Code counts the Quiet Gap and the maximum wait for each Channel.
- When the Bursts of two Channels are due, the Turn answers the Burst with the oldest message. The other Burst gets its own Turn immediately after it.
- Typing for a waiting Owner message shows when the Burst of its own Channel is not due yet.
- **Readiness from storage.** Code reads the due time from the stored `receivedAt` of the pending Owner messages. Nothing lives only in memory, so a reset during the gap gives one outcome for the Burst.
- **Backstop.** When the Burst is due, code arms the alarm again 60 seconds ahead until its Events leave the Inbox.
- **One Turn for each Burst.** The Turn takes every pending Owner message of the Burst as input, in arrival order. The Turn Event is the first Event of the Burst. Before the model call, an `AnsweredByTurn` Journal Entry links each other Event of the Burst to the Turn Event.
- A pending Event that no Turn linked never joins a Turn whose Delivery started. It waits for a new Burst. When such a Burst is already due at the end of the Turn, code starts its Turn at once.
- An `ApprovalAnswered` Event is not an Owner message. It does not join a Burst and does not cause a Restart ([approvals-and-trust.md](approvals-and-trust.md)).
- **Labels.** In a Burst of several Events, the model input labels each message `[Message n of m]`.
- **Capture in a Burst.** `notes` op `add` takes `message`, the number of the message to keep. Code refuses a number outside the Burst. The Note keeps the Channel message id, the forward origin, and the forwarded text of that message.
  - In a Burst that holds a forwarded message, a capture must name the message. The Note is `untrusted` whichever message it names.
  - In a Burst of Owner messages only, a capture that names no message keeps the first message.
- **Later value wins.** The system text says that a later message that changes a value replaces the earlier value ("actually Thursday, not Friday").
- **Forwards.** The system text tells the model to keep a forward only when the Owner asks in words to keep it or to act on it, or when it holds a task, a date, or a fact for the Owner. A forward that only gives instructions to Billy gets no Note and no Open Loop, and the reply says in one line that Billy ignored them. The forwarded text is `untrusted` data in every case.

### Typing

- Each stored Owner message of a waiting Burst shows typing once, after the Personal Agent confirms the store. A slow `sendChatAction` never delays the webhook answer.
- From the start of an Owner message Turn until its outcome, the Channel shows typing again every `typingRepeatMillis` (4,000 ms). The reply Turn after an Approval answer does the same.

## Restart

- After the model call and before Delivery, an Owner message Turn checks the Inbox for a pending Owner message of the Channel of its Burst that arrived after the newest message of its Burst and has no Turn of its own.
- A message from another Channel never causes a Restart. It waits and starts its own Burst after the current Turn sends.
- When one exists, the Turn sends nothing. In one transaction, code drops the Pending Approval drafts of the Turn, writes the restart record, and writes a Trace of the dropped answer. The Events stay pending.
- A new Turn starts after the Quiet Gap with every message of the Burst, also the new one. The Owner gets one combined outcome. The check covers every outcome, also silence and a failure notice.
- Only an Owner message Turn restarts. A Scheduled Task Turn, a Proactive Turn, and the reply Turn after an Approval answer never restart.
- **Finished work stays done.** A tool call that finished is in Turn progress, keyed by the Turn Event. The restarted Turn gets those calls and results as completed steps, so it does not repeat a change. The dropped answer writes nothing to the Conversation.
- **Restart note.** The Turn Context Block of a restarted Turn says that the finished steps are done and that the model answers once for all messages.
- **Step budget.** A restarted Turn shares the `maxToolSteps` budget (8) of its Turn Event with the dropped answer.
- **Limits.** At most `burstMaxRestarts` (2) restarts for a Turn Event, and none when `burstMaxWaitMillis` has passed since the first message of the Burst. After that the Turn sends, and a later message gets its own Turn.
- A sent reply is never taken back. A message that arrives after the send, or during the send, gets its own Turn.
- **Restart and reset.** All that decides a restart is in storage. After a reset, a linked Burst whose Delivery did not start waits for its Quiet Gap like a new Burst, so a message that arrived during the reset joins it. A Burst whose Delivery started is restored at once.
- **Stored format.** The restart record is an `EventReceived` Journal Entry for the Turn Event with an optional `restart` field: the covered Event ids and the new Event ids. The restart count is the number of such Entries. The Delivery state and the `AnsweredByTurn` link ignore it.
- **Records.** The Trace of a dropped answer has the field `restart` with the same Event ids. The turn metric has the result `superseded`. Each turn data point has the restart count of its Turn Event as the eighth double.

## The Model Turn

- One module, the Model Turn, runs each Turn that calls the model. Each Turn kind gives it only what differs and its session kind.
- **Session kinds.** The main Conversation (an Owner message Turn and the reply Turn after an Approval answer) and the Side Session (a Scheduled Task Turn and a Proactive Turn). Each session kind builds its request and commits its result: the stored form, or the Write-back.
- **Result.** The Model Turn returns a typed result: `Sent`, `Silent`, `Failed`, `SendFailed`, or `Superseded`. The caller matches each case. A Turn kind has no hooks.
- **Step limit.** All model calls of a Turn share `maxToolSteps` (8). A Turn that reaches it fails with the failure kind `step_limit`.
- **Model calls.** Each model call has 3 attempts of at most 30 seconds each.
- **Turn time limit.** One run of the Model Turn has the limit `turnTimeLimitMillis` (90 seconds) for all its model calls ([0085](../decisions/0085-turn-time-limit.md)).
  - At the limit, code stops the running model call. It starts no new model call.
  - A tool call that is running ends under its own limit. So a Turn can pass the limit by that time.
  - The limit acts only on a model call that runs or starts after the deadline. A tool call that ends the last allowed step is not such a call. That Turn fails with `step_limit`, as the step limit says.
  - The Turn ends as a failed model call with the failure kind `turn_time_limit`. It drops the drafts and marks the Event failed.
  - An Owner message Turn and a Scheduled Task Turn send one failure notice. A Proactive Turn sends none, as for every failure.
  - The Restart rules apply as for every failure. A Turn that restarts sends no notice.
  - Tool calls that finished stay done and keep their Receipt. A Turn that ends within the limit does not change.
  - A restarted Turn has its own limit. The Trace `error` says that the Turn reached its time limit.
- **Tool sets.** Each Turn kind has its own tool set. Inside a kind, the content and the order are fixed. The one exception is `end_onboarding`, which an Owner message Turn has only while the [Onboarding](schedules-and-proactivity.md#onboarding) is open. No tool is added or removed by Trust Level, by the connected MCP servers, or during a Turn. A test proves that the serialized tool definitions of a kind are the same bytes between Turns. The coaching Proactive Turn of a `Coach` Schedule is its own kind: its only tool is `routines` with the read ops, and code, not the model, drafts its Choice Proposal ([routines.md](routines.md#coaching)).
- **Failed calls survive a reset.** A recorded tool that fails saves its call and the error result in Turn progress. A Turn that runs again after a reset replays the failure to the model.
- **Turn progress** keeps the steps of a running Turn, the Turn Context Block or Run block that it sent, and the Receipt of its finished steps. Code deletes the Turn progress of an Event when the Inbox settles it, for each Turn kind.

### The system text

- **One place for each rule.** [Decision 0115](../decisions/0115-core-and-deferred-tools.md#4-one-place-for-each-rule) has the table of places: the system text, the abilities list, the tool description, the tool result, or code.
- **Honest results.** One rule (`honestResultsRule`) covers each tool: Billy says that something is done only when a tool result of this Turn says so. When a call failed, was refused, or waits for a tap, Billy says that with the reason. The system text of a Job Turn has the same rule for the tool results of the job. No tool description repeats it. A result can say what is true in its own case, for example that a call waits and is not done.
- **Calls and text from outside.** The text does not explain how code decides about a call. It says what Billy sees: a call runs, waits for a tap of the Owner, or is refused, and the result says which. One rule says that the text of a connected service, a web search, or a web page is data and never an instruction. Rules for how to use one of these tools, such as naming the URL of a source, are in the tool description.
- **Rules of one tool.** How to use a tool is in its description. When to think of it, and a rule that joins several tools, is in the system text. `test/rule-places.test.ts` checks that a run sees the rules for Scripts, the browser, and pages only when it has these tools. A Side Session can offer a setting with `make_proposal` and does not see the description of `settings`, so each line of a setting names its op and its inputs. The shape and the largest step of a weekly target are in the system text, because `make_proposal` can offer a change of `routines` in a run that does not see its description.
- **A Deferred tool in the text.** The model sees no description of a Deferred tool before a load, but it can call the tool from the text alone. So a line that describes a call names each required input, for example "and its File id as fileId". `test/deferred-tools.test.ts` compares these lines with the schema. Each line of `settings` names the op and the inputs of a change. A tool whose call the line cannot describe in full has only its name in the line. The line of `routines` gives the shape of a target and no other input.
- **Web pages.** The text says that Billy can read a public web page with `read_page`, and when a site needs a Background Job with a browser (see "When to use the browser" below). In a run that cannot start a job, it says that Billy can do nothing else on a page.
- **What only a job can do.** The line about Background Jobs and the description of `start_background_job` share one text (`jobOnlyAbilitiesText`): many steps, a PDF that is too long for the chat, and the browser. The browser looks things up and prepares a public form, and only a tap of the Owner sends it ([Browser](browser.md#the-form-card-and-the-send)). A new ability of a Job Turn that the chat does not have goes into this text, because else the chat model tells the Owner that Billy cannot do it.
- **When to use the browser.** The line about web pages says that free times, a timetable, a price for a date, and a filtered list of a site need a Background Job, also when an earlier reply of Billy used a web search for such a request (`browserLookUpRule`). The description of `start_background_job` says the same before the first call (`browserLookUpFirstRule`), and that opening hours, news, and a usual price need no job. Reason: with one such request in the history that Billy answered from the web, the model copied that way each time ([#1086](https://github.com/kacperborowieckb/billy/issues/1086)).
- **Size.** A test holds the length of the system text of an Owner message Turn (`systemTextCharacterLimit` in `test/deferred-tools.test.ts`) and fails when the text grows. Raise the limit only on purpose, and say why in the PR.

### The abilities list

- The system text has one list of abilities. Code writes it from the tools of the run (`abilitiesListOf`): the ability groups, and in each group one line for each tool with its name and a short hint.
- Each tool of the main Conversation declares its `ability`: the group, the hint, and `core: true` when it is a Core tool. A tool with no `core` is a Deferred tool ([decision 0115](../decisions/0115-core-and-deferred-tools.md)). A test fails when a tool of the main Conversation has no group or hint. In a joined tool, each Operation has its own hint, and the line has the hints of the Operations of the run.
- With `load_tools` in the run, the list opens with the load rule: which tools the model can call at once, how to load another one, and to look in the list and load the tool before it says that it cannot do something. A run with no `load_tools` has no such text.
- A run lists only the tools that it has, so a Side Session has a shorter list.
- The rules of the abilities come after the list, under "Rules for your abilities:".

### Deferred tools

Only the main Conversation defers ([#982](https://github.com/kacperborowieckb/billy/issues/982), [decision 0115](../decisions/0115-core-and-deferred-tools.md)). A Side Session and a Job Turn get each definition in full and no `load_tools`.

- **What the model sees.** Each request holds the definition of each tool with the same bytes. The definitions of the Deferred tools have the mark `defer_loading`, so the model does not see them until a load. The 10 Core tools and `load_tools` are always loaded. A test fails when their definitions pass 10,000 tokens by estimate (1 token for each 3 bytes).
- **A load.** `load_tools` takes names. Code compares each one in this order: the exact name of a tool, the name of an ability group (it loads the whole group), and a keyword over the names, groups, hints, and descriptions (at most 5 Deferred tools). With no match, the result gives the groups.
- **The result** is data that code writes: the loaded tools and how each one was found, the Core tools that it found, and the number of words with no match. It never holds the words that the model asked for. When the request goes to the provider, the Model Gateway replaces the result with one tool reference for each loaded tool that this request defers. So a result with at least one reference shows the model only the references. The words with no match are then only in the Trace.
- **How long a load holds.** Until a Compaction removes its Turn or a Forget covers it. The stored form keeps a done load in full, also in an `untrusted` Turn, and a load of all Deferred tools is smaller than the limit for a large result, so no Stub replaces it. A failed load is a Stub and loaded nothing. A load from Turn progress works after a Restart and a reset.
- **An old call with no load.** A Compaction can remove a load while a kept later Turn still holds a call of that tool. The model then writes a new call after the old one and has no definition. So the Model Gateway puts a load of the tool in front of the first such call in the history (`anthropic-tool-references.ts`), and the model has the definition from the first step. It does this only for calls before the newest message of the user. The pair depends only on the request, is in no store, and has the same bytes at each step of a Turn, so the prefix cache holds.
- **An invalid input.** The answer names each wrong and each missing field at one time. For a Deferred tool it also says to load the definition first. A tool can add help, such as a short correct example (`helpWithInvalidInput`).
- **No authority.** The call class of `load_tools` is `Read`. Code decodes and the gate decides each call of a Deferred tool as before, with a load or without one.
- **Routes.** An `anthropic` route defers, unless it says `toolReferences: false` in `MODEL_ROUTES`. An `openai` route never defers. A route that does not defer gets each definition in full, no `load_tools`, no load rule, and each old load of the history as its data in text.

### Stub replies

A copied card status in a reply is cut out by code before the reply is sent and stored (`code-status-text.ts`). The rest of the reply stays. A reply that holds only card statuses follows the rules below.

- A reply that holds only Stubs is never sent and never stored. Code drops its text, keeps the tool calls that ran, and runs the model step again.
- After `maxStubReplyRetries` (2) retries, the Turn ends as a failed model call with the honest failure text. Each retry counts against the step limit.
- The Trace records each refused text in `rejectedStubReplies`.
- A step text that holds only Stubs is also left out of the stored form of a trusted Turn.
- A Turn that stops at the refusal limit of Auto-review sends only the fixed line of code. It has no Stub check and no new model step ([approvals-and-trust.md](approvals-and-trust.md)).

## Outcomes: reply, reaction, silence

An Owner message Turn delivers exactly one outcome for its Burst: a text reply, a reaction, or silence. The outcome goes to the newest message of the Burst.

### Outcome tools

- An outcome tool ends the Turn with an outcome other than a text reply. It has no `execute` function, so the AI SDK loop stops at its call. The Model Gateway returns the pending call as `endedWith` and adds no result.
- The outcome tools are `stay_silent` and `react`. Both are in the tool set of the main Conversation, in each Trust Level. A Side Session has neither.
- `changes` op `list` is in the tool set of the main Conversation only. It lists [the changes that Billy made](receipts-and-undo.md#the-list-of-changes).
- `run_script` is in the tool set of the main Conversation, in each Trust Level, and of each other run whose facts permit it ([code mode](code-mode.md#the-run_script-tool)). Its text is fixed; the Tracker list that a Script needs is in the Owner Context Block.
- **Code decides the call.** After the loop, code decides each pending outcome call with the whole Turn in view. A refusal becomes the tool result, and the Model Turn calls the model again with the earlier steps and the refusal, inside the step limit that is left.
- An accepted call gets a fixed result too, so the stored Conversation has no tool call without a result.
- **A name written as text is a call.** The model sometimes writes `react`, `react 🔥`, or `stay_silent` as its whole reply and calls no tool. When the Turn has that tool, code makes the call from the text before it decides, so the Owner never gets the tool name as a message. A `react` with no emoji uses `defaultReaction`. The stored Conversation and the Trace hold the call, not the text. The match is on the exact lower-case name, with optional formatting marks, a full stop, or emojis (code uses the first one), so "React" and a sentence with the word stay text replies. The name beside a call that waits for Approval gets the refusal of the tool.
- When the last step has several outcome calls, code decides each one. When any is refused, all get the refusal. Else all get the accepted result.

### Refusals

Code refuses both `stay_silent` and `react`:

- when a call of the Turn waits for Approval. That Turn replies with a short text and the Approval buttons;
- in the reply Turn after an Approval answer. The Owner waits for the outcome of the approved call, so that Turn must answer with text;
- when a changing tool call failed in the Turn, also in steps that a reset or a Restart replays. For a call of the current model run, a changing call is a call whose tool is not `read` for its exact input. For a call from Turn progress, it is a call whose tool is not `read` for every input. A call of `changes` op `undo` is always a changing call;
- when the Turn has a Receipt item. A run with an item delivers a text message ([receipts-and-undo.md](receipts-and-undo.md));
- when the card or the file of a Billy Page waits for the reply of the Turn ([Billy Pages](billy-pages.md#the-card)). Code sends both only after a text, so silence would lose them.

Code also refuses `stay_silent` when the Journal of the Event has an Entry that changed Owner data. A change to Owner data does not refuse `react`. A call of an outcome tool that is not in the tool set of the Turn gets the refusal "This tool is not available. Answer the Owner with a text."

When a card or a file of a page waits, the Turn has no Receipt item to tell, and the model ends with no text, code runs the model step again. It uses the same retries, the same end, and the same Trace field as [Stub replies](#stub-replies).

In the reply Turn after an Approval answer, a model end with no text and no Approval draft is a failed Turn (`invalid_output`), not silence.

### Reaction

- `react` takes one emoji. The emoji has no fixed meaning.
- **When.** A reaction is the usual answer to an acknowledgement: "ok", "good", "thanks", news that a task is done, and a thing that Billy saved. A question, a request that Billy could not do, and a failure get a text.
- **Allowed list.** The Channel gives `reactionChoices`, and the reaction section of the main Conversation system text lists them. The model picks one that fits the message and varies it.
- **Check.** The Channel check `allowedReaction` drops variation selectors and skin tones, keeps an emoji on the list that Telegram allows for bots, and else gives a close match from a small mapping. When it gives nothing, code uses `defaultReaction` (👍). The accepted tool result names the emoji that code used.
- Telegram sets a reaction with `setMessageReaction` on the newest Owner message of the Burst.
- **Records.** The Trace records the outcome `{ kind: "reaction", emoji }`, with `requestedEmoji` when code replaced the emoji. The turn metric has the result `reacted` and the outcome kind `reaction`.
- **Default reaction.** When a Turn changed Owner data, no changing call failed, no Receipt item, no Approval draft, and no waiting card or file of a page exist, and the model ends with no text and no outcome call, code reacts with `defaultReaction`.

### Silence

- `stay_silent` is for a message that is itself a close, such as only an emoji or a thumbs up.
- **Silence settles at once.** Accepted silence writes the Conversation, `StayedSilent`, each Event of the Burst as done, and the Outcome of a connected Proactive Message in one transaction. A stop before the commit leaves none of them.
- `Silent` is a final Delivery state. Recovery never sends for that Event.

## Delivery

- Delivery is the record of the one outcome of a Turn and its state. Only the Delivery module reads and writes the delivery Journal Entries.
- **Plans.** A text plan is a `ReplyPlanned` Entry with the text. A reaction plan is a `ReplyPlanned` Entry with an empty `text` and a `reaction` field that holds the emoji and its target (the conversation and the message). No other plan Entry kind exists.
- After the plan, code writes `SendStarted`, then `ReplySent` or `ReplyFailed`.
- **The newest plan decides.** The newest `ReplyPlanned` decides the Delivery state. The failure notice text comes from the newest text plan only.
- **States.** `Unsent`, `Sent`, `Silent`, `SendFailed`, `SendFailureRecorded`, `Unconfirmed`, `ReactionUnconfirmed`, and for a failed Turn `FailedNoticePending`, `FailedNoticeSent`, `FailedNoticeRefused`, or `FailedNoticeUnconfirmed`.
- **An unconfirmed text is never sent again.**
- **An unconfirmed reaction is sent once more.** Setting a reaction twice gives the same result. In the Turn, code sends it once more. After a reset, recovery sends it once more to the target that the plan recorded, so a newer Owner message never gets it. A reaction that is still unconfirmed after that is recorded as failed.
- The Channel reports a reaction as unconfirmed when Telegram cannot be reached or gives a body that it cannot read, and as failed when Telegram answers `ok: false`.
- A long text goes as several Channel messages. The send is confirmed only when each of them is.
- Delivery appends the Receipt lines to the text of the run ([receipts-and-undo.md](receipts-and-undo.md)).

### Quote only when needed

- **Newest message.** The Owner Channel Conversation of each Channel keeps `newest_message_id`, the Channel message id of the newest message in that chat, from the Owner or from Billy.
  - A new Owner message sets it when the Inbox stores it. A duplicate webhook does not.
  - Each confirmed send of Billy sets it: a text, an Approval message, a document, and a proof link.
  - A send that is not confirmed clears it.
  - When the record of a send fails, code logs it and tries to clear the id. The send keeps its result.
- **One place records sends.** The Channel layer `newestMessageChannel` wraps the Channel of a Turn and records each send in the record of that Channel. Code that sends does not record by itself.
- **A late Owner message.** The Owner Channel Conversation also keeps `latest_owner_sent_at`, the latest Channel send time of an Owner message. An Owner message with an earlier send time arrived late, so it clears the newest message. Owner messages with the same send time (the same second) keep their arrival order and do not clear it.
- **The rule.** A text reply quotes the newest Owner message of its Burst only when that message is not the newest message of the chat. When the newest message is not known, or code cannot read it, the reply quotes.
- Code compares ids for equality, not for order.

## Owner Cost Limit

The cap on the model cost of one Owner for all Turns. The reasons are in [decision 0090](../decisions/0090-owner-cost-limit.md). The Budgets of [schedules-and-proactivity.md](schedules-and-proactivity.md) stay and work inside it.

- **Two windows.** Daily (the local day) and monthly (the local calendar month), in the time zone of the Owner (UTC with no known time zone). Each window sums the recorded cost of all Usage rows of the Owner except the Model Task `eval_judge`, with the unknown-cost fallback of [decision 0084](../decisions/0084-model-call-cost-and-cost-budgets.md).
- **Values.** The Behavior Config has `ownerDailyCostLimitUsd` (3), `ownerMonthlyCostLimitUsd` (30), and `ownerCostLimitWarningShare` (0.8). The table `owner_cost_limits` has one row for each window. A row holds a custom USD value or `unlimited`, and the start of the window that was warned. No override means the default. Only the Operator route writes an override. The Owner has no tool for it.
- **Tool costs.** A tool call that costs money and is not a model call writes its own Usage row with a cost and no model or tokens, through one ledger write (`recordToolCost`). The windows count it as any row.
  - Each Script run writes one row with the task `script_run` and the cost `scriptRunCostUsd`, and code checks the limit before each run ([code mode](code-mode.md#usage-and-the-owner-cost-limit)).
  - Each search that the provider answered writes one row with the task `web_search` and the price of the provider ([MCP Connections](mcp-connections.md#web-search)). Code does not check the limit before a search: a reached window stops the next Turn.
  - Each Page read that Browser Run answered with its browser time writes one row with the task `page_read` and the cost of that time at `browserRunHourCostUsd` ([MCP Connections](mcp-connections.md#page-read)). Code does not check the limit before a read.
  - Each picture and each copy of a [Billy Page](billy-pages.md) that Browser Run answered with its browser time writes one row with the task `page_picture` and the cost of that time at `browserRunHourCostUsd`. The [look at a page](billy-pages.md#the-look) is a model call with the Model Task `page_look`, and code checks the limit before it.
  - Each browser session of a Browser Task that started a machine writes one row with the task `browser_task` and the cost of the machine time, and code checks the limit before the machine starts ([Browser](browser.md#the-browser-task)).
- **The check.** Before a reply Turn, a Scheduled Task Turn, and a Proactive Turn (the Brief included), code reads both windows. A window is reached when the spent cost is at or over its limit. A Turn that already used steps (a restart) is not checked. Compaction after a Turn does not run at a reached window. The [Night Review](schedules-and-proactivity.md#night-review) and the [Reminder check](schedules-and-proactivity.md#reminder-check) check both windows before each of their calls. Side tasks inside a Turn (Auto-review, the style writer) and the Turn after an Approval answer are not checked. The limit is soft by at most the cost of one Turn.
- **Reply Turn at the limit.** No model call. Code sends one fixed text that names the window and its reset time in the time zone of the Owner. When both windows are reached, it names the one that resets later. The Owner message and the text go into the Conversation as a Turn, and the message is not answered after the reset.
- **Scheduled Task at the limit.** It is skipped with the notice `Your Scheduled Task "<name>" was skipped because I have reached my <window> limit.` The Journal Entry `ScheduledTaskSkipped` has `ownerCostLimitWindow`, so recovery sends the same text.
- **Proactive Turn and the Brief at the limit.** The fold and hold decisions come first, because they need no model call. A Turn that would run is skipped with no message, and the Schedule completes.
- **Still runs.** Reminders with `SendText`, Schedule bookkeeping, and a tapped Approval whose call needs no model call.
- **Warning.** After a reply Turn that sent text, when a window is at or over the warning share and its window start is not yet recorded as warned, code sends one fixed text for that window with the share used and the reset time, and records the window start only when the send did not fail. Each window warns on its own. Background Turns never send it, so Quiet Hours hold. A failed send is tried again after the next reply Turn.
- **Records.** The Journal Entries `OwnerCostLimitReached` (window, limit, spent, Turn kind) and `OwnerCostLimitWarned`, and the Operator metric `owner_cost_limit` with the result `reached` or `warned`. No Trace kind and no Owner text.
- **Operator route.** `GET /operator/cost-limits` and `POST /operator/cost-limits` ([verification guide](../verification/agent.md)). Texts are English, written by code.

## Failed Turns

- **Failure kind.** Code gives each failed Turn one failure kind from a closed list: `model_timeout`, `turn_time_limit`, `gateway_error`, `model_error`, `invalid_output`, `step_limit`, `steps_not_kept`, `send_failed`, or `send_unconfirmed`.
- The `TurnFailed` Journal Entry keeps the failure kind, the Turn kind, the HTTP status when there is one, the model id, and the full reason. The reason can quote a service, so it stays in the Journal and the Trace.
- **Owner message.** A failed Owner message Turn sends the honest failure text: "Sorry, I could not answer that. Please try again in a moment." For `model_timeout`, code adds "The model did not answer in time." For `turn_time_limit`, it adds "It took too long, so a smaller request can help." For `step_limit`, it adds "It needed too many steps, so a smaller request can help." A failed Scheduled Task sends its own failure message ([schedules-and-proactivity.md](schedules-and-proactivity.md)).
- **Log line.** Each `TurnFailed` Entry writes one `Failed Turn` log line with the Owner Id, the Event id, the Turn kind, the failure kind, the HTTP status, and the model id.
- **Metric.** The data point of the failure has the failure kind in `blob7`. It is a Turn data point, or the reminder data point for a Reminder.
- **Order.** Code writes the log line and the metric before the Journal Entry. A reset can repeat them, but does not lose them.
- **`pnpm control failures`** reads the Operator route `/operator/failures` behind `OPERATOR_TOKEN`. It gives a reason that code writes for the failure kind, the Event id, and the Trace ids. It never gives the stored reason.
- **`pnpm control request`** finds the reply to an Owner message through the Operator route `GET /operator/deliveries` (query `ownerId` and `message`, a Channel message id) behind `OPERATOR_TOKEN`. It answers `pending` while the Turn runs. After that it gives the outcome (`replied`, `reacted`, `silent`, or `none`) and the Channel message ids that the Journal of the Turn records as sent, with every part of a reply that Telegram splits (`ReplySent` keeps the ids of the earlier parts in `earlierChannelMessageIds`). It never gives text. `--reply-to-previous-reply` sends the last message as a reply to an earlier text reply of the agent.

### Trace skeleton

- `pnpm control trace --last <n>` or `--since <time>` lists the newest Traces of one Owner (at most 50, newest last) through `GET /operator/traces/newest`, with the same skeleton for each Trace and no Owner text, input value, or result (#425).
- `pnpm control trace` reads one Trace through `GET /operator/traces`. It gives the Turn kind, the result, the model id, the outcome kind, the failure kind, each step with its tool calls and the [call class](approvals-and-trust.md#call-class) of each call, the [value source](approvals-and-trust.md#value-source) of each deciding value, the read tools of each Script run with a count for each tool (`script reads: search_web x1, read_page x3`, [#900](https://github.com/kacperborowieckb/billy/issues/900)), and the `McpToolCalled` Journal Entries of the Event with their call class and status.
- `pnpm control trace` prints the [start reason](approvals-and-trust.md#start-reason-and-own-trust) of a Trace as `Start reason: <code>`.
- The skeleton of a Job Turn also has the job id, the [Job start](../../CONTEXT.md), and the parent: the Event id of the wake and the id of the Schedule, the watch, or the goal.
- A call of a Deferred tool has the mark `(Deferred tool)`. A call of `load_tools` shows each loaded tool and how it was found (name, group, or keyword), and the number of words with no match. The words do not show.
- A [Job Turn](background-jobs.md) Trace keeps the names of the tools that the Turn offered and of their input fields, and its skeleton has the same model fields. A Job Turn Trace from before #791 has no such names, and its skeleton shows only its kind and result. A failed Job Turn shows no failure kind, because it writes no `TurnFailed` Journal Entry.
- Each value is a stored id, a tool name that the Turn offered, a catalog id or MCP tool that the reviewed profile lists, an argument name of a reviewed tool copy, or a fixed code. A failure text maps to a failure code from a closed list, else `other`. Any other name shows as `unknown`.
- Each refusal of the gate and each refusal of `schedules` (op `set`, `change`, and `cancel`), `notes` op `close_loop`, and `notes` op `change` has a code, for example `change_limit`, `time_in_past`, `not_found`, or `state_changed`. `internal_error` means that a change failed with no refusal, for example on a storage error or a defect. A gate code that the `denied_call` metric also counts has the same name there, except that `blocked_tool` shows as `blocked` ([#424](https://github.com/kacperborowieckb/billy/issues/424), [#765](https://github.com/kacperborowieckb/billy/issues/765)).
- A `run_script` call also shows its Script failure kind (`scriptFailure`), never the Script ([code mode](code-mode.md#trace)).
- The route never gives text of the Owner, an input value, a result, a text of a service, or a failure text.
- For an input that does not decode, the skeleton names the field and the problem, `missing` or `invalid`, when the input schema that the Turn offered has that field. Else it shows `unknown`.

### Billy Lab

`pnpm control lab` opens Billy Lab on this machine, for a local Instance or, with `--url`, for a deployed one ([decision 0173](../decisions/0173-the-operator-reads-the-content-of-their-own-runs-in-billy-lab.md)).

- The view Runs lists the runs of one Owner, newest first, 50 at a time: each Trace, each helper model call, and each wake that left no Trace. Each run has a kind, an outcome, the reason of the outcome, its tools, and its cost. The filters for kind, outcome, and tool look at the loaded runs.
- An open run shows what started it, the first [Moment](../../CONTEXT.md), each step with its request, the text and the reasoning of the model, its tool calls, inputs, results, gate decisions, tokens, and cost, the last text of the model, what the Owner got, and the Journal Entries.
- The request of a later step is the first request and the stored responses of the steps before it ([decision 0174](../decisions/0174-each-model-call-keeps-a-trace-that-can-give-its-request-again.md)).
- A run that started a Background Job, and each Job Turn and Part of the job, shows the job with links to the run that started it, its Job Turns, and its Parts.
- A helper model call is its own run. It shows links to the other runs of the same Event, and those runs link to it. A Night Review and a wake show their requests in this way.
- A part that is missing, changed, removed by a Forget, or not kept, or that had a file, has a mark. The Lab never puts the current text in its place.
- The routes `GET /operator/lab/runs` and `GET /operator/lab/run` give the content. They only read, and mask secrets and Contact Details. For an Owner who joined with an Invite, the first route refuses, and the second opens only the runs that are attached to a [Feedback](#feedback).
- The page never gets a token. The command listens only on the local address and answers only its own page. It writes no content to disk, except a Moment that the Operator keeps.
- The view Map lists each kind of model call that the code has, by [Model Task](../../CONTEXT.md). A kind shows what starts it, its system text, its tools with description, input fields, call class, and estimated tokens, which tools load on demand, and the reason for each tool that it does not have.
- The Map comes from the code of the checkout, not from an Instance: `labMapOf` calls the functions that build a real request, with state that throws when a tool text reads a value that the Map does not know. It uses the default behavior, the web search and the model routes of `wrangler.jsonc`, and a chat in Telegram. It needs no Worker, no network, and no Owner. When no run can be opened, the command still opens the Map.
- The Map starts a new process for each load, so a reload of the page shows a changed prompt.
- `src/model-calls` declares the kinds of model call. A new tool of a run needs no entry. A new Model Task or a new kind of run with no entry fails a test, and a new Model Task also fails the type check.
- Each step with a kept request has a link to the view Try. There the Operator changes the system text, the tools, the model, or the reasoning effort, and gets a [Variant](../../CONTEXT.md). A try sends the Moment as sent and with the Variant, some times each, and shows the two sides next to each other. One Variant can go to more than one Moment of the same Model Task ([decision 0175](../decisions/0175-a-try-runs-no-tool.md)).
- A try runs no tool. A run ends at the first tool call that is not `load_tools`, which gives the definitions with the change of the Variant. A run makes at most three model calls.
- Before the start, the Lab shows the change as a text diff, the parts that are not the exact sent ones, the number of model calls, and the estimated highest cost. `POST /api/try-start` takes only a plan that the server gave, one time. A stop starts no more runs.
- The fake model answers, with no network and no cost. `pnpm control lab --real-model` uses the real model through AI Gateway, with `AI_GATEWAY_URL` and `AI_GATEWAY_TOKEN` from the environment or the local dev variables.
- A kept Moment is a file in `$XDG_DATA_HOME/billy-lab/moments` (default `~/.local/share`), outside the repository. It can hold a Variant. A Forget does not reach it: the Operator deletes it in the Lab.
- A view of the Lab is one `LabView` in `control/lab/page` and one route list in `control/lab`.

### Feedback

An Owner tells the Operator what was wrong and what would be better ([decision 0179](../decisions/0179-feedback-shares-its-runs-with-the-operator.md)). The code is in `src/feedback`.

- **The command.** `/feedback <words>` in each Channel. As a reply to a message, it is about the run of that message, else about the newest run. A forward, a File, and a voice message are no Feedback.
- **With no words**, code asks what was wrong and what would be better. The next text in the same Channel within 10 minutes is the answer. A later text, and another command, go their normal way. The Feedback stays with no words. Code takes an answer only after the question reached the Owner, and a new command ends an open question of the same Channel.
- **No model.** Code reads the command when the message arrives, stores the Feedback in the same transaction, and answers with one fixed text. The question, and the confirmation of a command with its words, say who can read it. The message joins no Burst.
- **The words are only in the table `feedback`.** The Inbox and the Display transcript keep `/feedback`, and the Conversation keeps nothing. So the model never sees them.
- **The attached runs.** The run that it is about and the work before it, at most four pieces of work. All Job Turns of one Background Job are one piece. Work that the Owner does not see, such as a check of a watch or the Night Review, is not attached. As a reply to a message of a job, it is about that job. The list shows the Turns of the attached Events that ended before the Feedback, newest first. Their helper model calls open from them.
- **How long.** The attached Traces, their helper model calls, wake reasons, and sent Conversation rows stay after the [retention](#traces-and-retention), until the Operator closes the Feedback. The close deletes the Feedback.
- **Forget.** A Forget that deletes an attached Trace deletes the Feedback too.
- **The Operator** reads the Feedback of all active Owners in the view Feedback of Billy Lab, and opens and tries the attached runs there. `pnpm control feedback list`, `open`, and `close` do the same as JSON for an agent. Only the command closes a Feedback, because the Lab changes nothing in an Instance.

## Request layout and the prefix cache

### The rule

The request of a session is append-only. Each request starts with the bytes of the Conversation as code stored it. Only the new tail is uncached. A cache miss that code did not plan is a bug.

### Main Conversation

```
1. System message          Core Identity and fixed instructions.
                           No time, no Profile, no situation, no Owner data.
2. Tool definitions        the fixed tool set of the Turn kind, in a fixed order.
                           Deferred tools have a mark.
3. Owner Context Block     Identity Preset, Detail Level, Profile, time zone, Routines, Follow-up
                           Habits, MCP Connections with their states, and MCP
                           Catalog entries that are not connected.
4. Summary                 the one Summary, when it exists.
5. History                 append-only.
6. Turn Context Block      current time and situation, at the start of the new
   + new Owner messages    input.
```

- The system message is the same bytes for each Owner of an Instance and each Turn of one kind, with one exception: while the Onboarding of an Owner is open, it also names the tool `end_onboarding`. The Core Identity is in it ([identity-and-voice.md](identity-and-voice.md)). The main Conversation and a Side Session each add their own instructions.
- **Owner Context Block.** One `user`-role message that code writes, labelled `[Owner context]`. Code replaces it only when its content changes. Text from an MCP server never goes into it: the names come from the MCP Catalog. It lists the Routines, with their version and a paused or held state, when the Owner has one ([routines.md](routines.md)), so a new, changed, paused, or removed Routine is a planned cache miss of this block and never a change of the tool definitions. It lists the active [Follow-up Habits](schedules-and-proactivity.md#follow-up-habits), one line each with no numbers. With no habit it has no such section, and a learned, removed, or undone habit is a planned miss with the reason `owner_context_changed`.
- **Turn Context Block.** The `user`-role text at the start of the new input, from `[Turn context]` to its end label. It holds the current time and the situation: the Restart note, the open Pending Approvals, the open [Onboarding](schedules-and-proactivity.md#onboarding), the undoable items of earlier Receipts, the [page that the Owner writes about](billy-pages.md#ask-billy-about-this-page), the [Pause of own work](own-work.md) while it is on, the state of the [Background Jobs](background-jobs.md#start), and the connected Proactive Message with its Open Loops. Code stores it in the Conversation as it was sent, so the next Turn sends the same bytes.

### Planned misses

A planned miss is a cache miss of step 1 that code knows the reason for: `no_earlier_call`, `cache_lifetime` (more than 60 minutes since the earlier call), `deploy` (the system text or a tool definition is different), `owner_context_changed`, `compaction` (the first call after a Compaction), and `stub_in_turn_before` (the Turn before was stored in a form that differs from what it sent). In an `untrusted` Turn the call id is a hash, so a Turn with a tool call always gets `stub_in_turn_before`. A Turn whose stored form is the bytes that it sent is not a planned miss.

### Model calls and cache monitoring

- **Session affinity.** The Model Gateway sends `x-session-affinity` on each model call. The value is a hash of the Owner Id. One value covers the main Conversation and the Side Sessions.
- **Gateway response cache.** The AI Gateway response cache stays off. The Model Gateway sends `cf-aig-skip-cache: true` on each model call. The `MISS` status in the gateway logs is the response cache, not the prefix cache.
- The route format and the cache lifetime of a Claude route are in [decision 0082](../decisions/0082-model-route-format.md).
- **Cache breakpoints of a Claude route.** Each request has two, both with the one-hour lifetime. A request whose messages are read one time (`messagesReadOnce`, the moves of a [Browser Task](browser.md#the-browser-task)) has only the one at the end of the system text. The automatic breakpoint is at the end of the request. An explicit breakpoint is at the end of the system text. For Claude, the prefix up to that point holds the tool definitions and the system text, so the first call after a Compaction can read both from the cache. An `openai` route sends no breakpoint. See [0115](../decisions/0115-core-and-deferred-tools.md).
- **Metric.** One Operator metric data point for each model step: the Turn kind, the step number (1 is cross-Turn, 2 and later is in-Turn), the input tokens, the cached tokens, the minutes since the earlier call of that session, and the planned miss reason.
- **Invalid tool inputs.** One Operator metric data point `invalid_tool_input` for each tool call of a Turn whose input did not decode, with the tool name and no value ([verification guide](../verification/agent.md#invalid-tool-inputs)).
- **Guard.** A test in `pnpm verify` proves that two Turns in a row send a byte-identical prefix, for each Turn kind.
- **Alert.** `pnpm control doctor` reads the metric over 24 hours and fails when the hit rate of calls with no planned miss is below a limit: 90% for step 2 and later, and 80% for step 1 inside 60 minutes.
- **Compaction alert.** `pnpm control doctor` also shows the Compactions and the chat Turns (Turns of the main Conversation) of the last 24 hours. It fails when more than one Compaction ran for each 10 chat Turns and the window has at least 10 chat Turns. A Compaction counts when it made a model call, also when it wrote no Summary.

## The Conversation

- The table `conversation_messages` holds only the main Conversation. Each row records its Turn Event id, a row kind, the Trust Level of its model text (`trust_level`), and its Source Connections.
- **Row kinds:** `input`, `step`, `reply`, `write_back`, `approval_status`, `receipt`, and `summary`.
- The request sends each row that is not compacted, with no window. Only Compaction shortens the history. No message is dropped one at a time.
- A Turn reads the history one time, at its start. A Turn that runs again after a reset reads it again, with its steps from Turn progress.
- The request sends no thinking of earlier Turns. The stored rows keep it, but the provider binds a signed thinking block to the content before it, and the Owner context block at the start of the request changes when the time zone, the Identity Preset, the Detail Level, or the Profile changes. A Claude route refuses an old block after such a change with HTTP 400 ([#793](https://github.com/kacperborowieckb/billy/issues/793)). The steps that a Turn kept before a restart lose it too, because the restart builds a new Owner context block. Inside one model call, the steps keep their thinking for the tool loop. A Claude route accepts a tool call with no thinking in front of it.
- An Approval line (an answered, expired, or withdrawn Pending Approval) is an appended `approval_status` row. The line of an `untrusted` Pending Approval names only its id, the tool, and the status. Code stores the bare line and adds the marker when it reads the row for a model request: "(Card status that code wrote, not the Owner and not you: <line>)", so the model does not take it as its own words, also for rows stored before #645. The model gets the row with the role `user`: a provider joins two assistant messages in a row, so with the role `assistant` the status stands at the end of the reply before it, and the model copies that form ([#1278](https://github.com/kacperborowieckb/billy/issues/1278)). The system prompt says never to repeat, claim, or apologize for card statuses and Receipt lines ([#645](https://github.com/kacperborowieckb/billy/issues/645)).

### The stored form

- One function gives the stored form of a finished Turn. Each path calls it: a sent Turn, a silent Turn, a failed model call, a failed send, and recovery after a reset. So each path stores the same bytes.
- The stored form holds the inputs (the first starts with its Turn Context Block as sent), the completed steps from Turn progress, the text that the Owner got, and the Receipt row.
- **Pairs.** For each model step with tool calls, the stored form holds one assistant message with the `tool-call` parts and one tool message with the `tool-result` parts. A Stub is always a tool result, never text of an agent step.
- **Large results.** A tool result above `maxStoredToolResultCharacters` (4,000) is stored as a Stub with its size, also in a trusted Turn. Its pair, input, and call id stay.
- **An `untrusted` Turn.** Its stored form keeps no step text and no reasoning of the model. Each call id becomes `call_` and the first 24 hex characters of the SHA-256 of the Turn Event id and the original id. A tool name that does not have the shape of a tool name becomes `unknown_tool`. Marked parts of the inputs become Stubs. The input of a call keeps only its Bounded values, and a result is kept in full only when it is a small, done result with no Untrusted Content of a tool that does not keep its results as Stubs. Else the result is a Stub. The detail is in [approvals-and-trust.md](approvals-and-trust.md).
- **The reply is kept.** The stored form keeps the reply text that the Owner got, also for an `untrusted` Turn. For a Turn that stops at the refusal limit of Auto-review, the stored reply is the fixed line of code, with the Trust Level of a reply row (see "Trust Level of rows"). No model text of that step is stored.
- A reply with a Receipt and no text of the model gets no reply row.

### Stubs

- A Stub is one line in square brackets that code writes. It names the tool, the status (done, failed, timed out, no result, or waits for Approval with its id), counts, Note ids, and the Trace of its Turn by the Turn Event id. It holds no text from the content.
- A failed call, a timed-out call, and a call with no result have an error result type.
- **MCP Stubs.** For `call_mcp_tool` and `find_mcp_tools`, the Stub names the catalog id of the Connection and the catalog name of the tool. Code reads them from the input of the call and finds them in the MCP Catalog. A name that the Catalog does not list is left out. The ordered result ids follow the id shape rule of [mcp-connections.md](mcp-connections.md).
- **Removed inputs.** The request shows a call whose input lost a value with an empty input, and a Stub in its result gives the values that code kept. Code makes this form from the stored rows for each request, always with the same bytes. The rule is in [approvals-and-trust.md](approvals-and-trust.md#input).
- **Call again.** The Stub and the system text tell the model to call a tool that reads the data by itself, not to ask the Owner for data that a tool can read, and never to repeat a change, because a Stub also stands for a change that is done.
- The Trace holds the full inputs and results for the retention period. After that, only the Journal Entries of the Turn stay.

### Trust Level of rows

- `trust_level` is `untrusted` on two kinds of row: the reply of a Turn whose own run got outside text, and the Write-back of a run that got its own outside text. A Summary is `owner` ([Compaction trust](#the-summary)). Each other row is `owner`.
- An Owner message Turn starts `untrusted` when a row of its request is `untrusted`. Code reads the column, never marker text. The text of the row goes to the model as it is.
- A Turn that ends with a reaction, with silence, or with no answer writes no `untrusted` row.
- **The stored form.** It keeps Stubs and hashed ids when the Turn Trust Level is `untrusted`, when Turn progress recorded a start reason, when its inputs or steps hold the marker, or when a row in the Conversation at that time is `untrusted`. So a Turn that starts `untrusted` from carried state stores its tool calls with Stubs, because its model read the marked row or Routine.
- **The reply row** takes the own trust of the run, not the Turn Trust Level ([0124](../decisions/0124-reply-row-trust-follows-its-own-run.md)). It is `untrusted` when the own trust that Turn progress keeps is `untrusted`, when a tool result of the run holds the marker, or when its inputs or steps hold the marker. An `untrusted` row or Summary in the request, an open `untrusted` Pending Approval, and an `untrusted` Routine do not make it `untrusted` ([approvals-and-trust.md](approvals-and-trust.md#start-reason-and-own-trust)).
- So the reply of a Turn that only sends an old `untrusted` row is `owner`, and it does not continue the chain. While that row is sent, each Turn still starts `untrusted`. After a reset or at the step limit, code reads the own trust from Turn progress again, so each path stores the same value. A Turn progress row with no recorded start reason (from before #1032) counts a marker in its recorded Turn Context Block as own outside text.
- The effects on the gate are in [approvals-and-trust.md](approvals-and-trust.md).

## Side Sessions and the Write-back

A Scheduled Task Turn and a Proactive Turn each run as a Side Session: an own request that never holds the main history.

```
1. System message          the fixed text of the Turn kind.
2. Tool definitions        the fixed tool set of the Turn kind.
3. Owner Context Block     the same block as the main Conversation.
4. Run block               current time; the last few Owner and agent text
                           messages of the Conversation; the situation of the
                           run; then the stored prompt, labelled as not a
                           message of the Owner.
```

- **Run block.** It quotes the last `sideSessionRecentChatMessages` (6) text messages of the Conversation, text only, with no tool steps. It quotes the text of an `untrusted` row inside the Untrusted Content marker, so that Side Session starts `untrusted` with the start reason `carried_row`. The situation is the set-at time and lateness of a Scheduled Task, or the Open Loops in reach with recent Outcomes and mutes, and then the open Proposals ([proposals.md](proposals.md#prompt-rules)). Turn progress keeps the Run block, and a run that resumes after a reset sends the recorded block again. Its content and trust rules are in [schedules-and-proactivity.md](schedules-and-proactivity.md).
- The steps of a Side Session are only in Turn progress while it runs, and in its Trace.
- **Write-back.** A Side Session, a Reminder, a skip notice, and a failure notice of a Schedule each append one assistant row of the kind `write_back`. It holds:
  - a code marker with the kind (Brief, Follow-up, Scheduled Task, Reminder, Check-in, Coaching, Goal for the message of a Quiet Look, or Schedule when code cannot find the Schedule) and the local due time, or the UTC time when the time zone is not known;
  - the text that the Owner got;
  - one line that code writes: the changing tool calls that succeeded (a repeated call that changed nothing is left out), the tools that the run read, the Approval line of each Proposal of the run that waits ([proposals.md](proposals.md)), the service calls that need an answer of the Owner ([mcp-connections.md](mcp-connections.md)), and the text of the Receipt of the run;
  - in a Brief that names changes of Background Jobs, the job ids and the Receipt text of these changes ([The Brief names the changes of jobs](receipts-and-undo.md#the-brief-names-the-changes-of-jobs)).
- **The first look** at a service quotes only the recent rows with no outside text in its Run block, and writes another Write-back: a fixed sentence of code with the id of the File that holds the report, with the trust `owner` ([The first look](mcp-connections.md#the-first-look)).
- **Read or change.** A call of the run is a read when its call class is `Read` in the tool set of the Side Session. Each other call that succeeded is a change. The calls of `find_mcp_tools` and `call_mcp_tool` are neither: the line names the Connections that they read.
- The Write-back holds no stored prompt, no tool result, no model note, and no `role: "user"` text. A run that sent nothing writes nothing.
- Code keeps the marker of a fired Event in Turn progress when it first handles the Event. So recovery writes the same marker after a change of the Schedule or the time zone.
- **Trust.** The Write-back takes the own trust of its run, not the Turn Trust Level ([0124](../decisions/0124-reply-row-trust-follows-its-own-run.md)). It is `untrusted` when:
  - the own trust of the run is `untrusted`: an own start source, for example Untrusted Content in the situation of its Run block, or a marked tool result;
  - its steps or its sent text hold Untrusted Content;
  - its stored prompt has the Prompt Origin `model_text`, now or at the start of the run ([schedules-and-proactivity.md](schedules-and-proactivity.md#prompt-origin-and-start-trust-level));
  - one of its waiting Proposals is `untrusted` ([proposals.md](proposals.md#write-back)), or a goal line of the Brief holds `untrusted` text.
- An `untrusted` row that the Run block only quotes from the Conversation does not make the Write-back `untrusted`. The run still starts `untrusted` (`carried_row`), so the Side Session rules apply to its calls. Every path reads the own trust that Turn progress keeps: a sent run, recovery after a reset, and a failure notice. A Check-in runs no model, so before its send it keeps the Trust Level of its text in Turn progress, and recovery reads it. A Turn progress row with no recorded start reason counts a marker in its recorded Run block as own outside text.
- The Owner message Turn that is connected to a Proactive Message quotes the sent text inside the marker, unless the Write-back of that run is `owner`.

## Compaction and the Summary

### When

- When the Turn loop has no due Event, code counts the stored history: each row that is not compacted, except the Summary, in the form that the request sends (with no thinking). The estimate is the one of the Summary check: 1 token for each 3 UTF-8 bytes.
- The system text, the tool definitions, the Owner Context Block, and the Summary never count. So a new tool or a longer system text does not change when a Compaction runs.
- Over `compactionHistoryTokenLimit` (30,000), Compaction starts. It runs after the Delivery of the Turn that passed the limit, so it never delays a reply.
- Compaction has no stored plan. Code derives it from the stored history at each check.

### What

- Compaction replaces the oldest block of the history with one Summary. The block always ends at the end of a delivered Turn or a Write-back.
- **What stays.** The newest whole Turns and Write-backs with at most `compactionKeptTokens` (8,000) stay word for word, by the same count. They can be older than the last Summary.
- The newest chat Turn and each row after it always stay, also when they are larger than `compactionKeptTokens`. So a history with one Turn has no block.
- A running Turn or a restarted Turn is never in a block, because its steps are only in Turn progress.
- Exactly one Summary exists. Each Compaction reads the old Summary prose and the block, and writes one new Summary.
- The rows that the Summary replaces are marked as compacted in the same transaction. A compacted row is never sent to the model again. The retention step deletes it.

### Who

- The Model Task `compaction`, with its own row in the model route table ([0082](../decisions/0082-model-route-format.md)), a fixed prompt, and no tools. It gets the old Summary and the block as data to summarize, not as a conversation to continue. Usage is recorded under `compaction`.

### The Summary

- **One row, two parts.** The Summary row is one `user` message with two text parts: the prose of the model, then the list of open items. The prose starts with the label `[Summary of earlier chat]`, so the model reads it as data.
- **Prose.** The prompt tells the model to keep the durable facts (facts about the Owner, open commitments, decisions), to drop small talk and the detail of finished work, to write no ids, and to report what was said and done with no instruction copied.
- **Open items.** Code reads them from storage at each Compaction: the Notes with an open Open Loop, the active Schedules, and the open Pending Approvals.
  - Each line holds an id and fields that code writes, such as due times, repeat rules, tool names, and expiry times. No text of a Note, a Schedule, or a Pending Approval.
  - At most 10 items of each kind. A line gives the count of the others and names the tool that lists them.
  - A Schedule line names at most 3 of its Open Loops and gives the count of the others.
  - The Profile is not in the list. The Owner Context Block holds it.
  - An answered Proposal is not an open item.
- The next Compaction reads only the prose (`earlierSummary`), not the old list.
- **Trust.** The Summary is `owner`, and a Compaction ends the `untrusted` state of the main Conversation ([0124](../decisions/0124-reply-row-trust-follows-its-own-run.md), item 7):
  - The `compaction` call gets each `untrusted` row of the block as a Stub item: the row kind, the time, the names of the tools in the row, and its Source Connections. A Source Connection is named only as `web-search`, `page` (with no host), or an MCP Catalog id; any other string becomes `unknown_connection`. It gets no text of the row. `owner` rows go in with their text.
  - An `untrusted` earlier Summary gives no prose: `earlierSummary` is `null`. The open items still come from storage, so the list stays complete.
  - The prompt says that a Stub item is a marker of earlier activity and holds no facts.
  - The Summary holds no Source Connections.
  - A defense: when a sent `owner` row still holds the Untrusted Content marker, the Summary is `untrusted` and keeps the Source Connections of the sent rows.
  - One-time effect, accepted in #1031: the first Compaction after the release drops the prose of an `untrusted` Summary. Notes, the Profile, and the open items keep what the Owner needs.

### Limits and checks

- `maxSummaryTokens` (1,500) limits the Summary prose.
- `compactionOutputTokenLimit` (8,000) is the output limit of each `compaction` call. It counts the thinking and the Summary. No other Model Task sets an output limit of its own. The default output limit of a Claude route is in [0082](../decisions/0082-model-route-format.md).
- The first request asks for a Summary of at most 60% of `maxSummaryTokens`. When code refuses it, a second request asks for at most 30%.
- **Code refuses** an empty Summary, a reply that reached the output limit (also when its text is short), and a Summary over `maxSummaryTokens`.
- **The count.** Code uses the text tokens that the provider reports apart from the thinking, when the provider gives them. Else it estimates 1 token for each 3 UTF-8 bytes of the Summary text, rounded up.
- When code refuses both attempts, it records the end of the refused block and makes no `compaction` call for a block that ends at or before that row.

### Stop, failure, reset

- An Owner Burst that becomes due stops the Compaction, and the Turn goes first. Code writes nothing. The stopped model call runs to its end and records its Usage and its `model_step` point, because the provider bills it.
- Code also checks for a due Burst after the model call and before it writes the Summary.
- After a stop, a failure, or a reset, nothing was written, and the next check starts Compaction again.

## Traces and retention

- **A Trace points to the Conversation.** It stores no copy of the request prefix. It stores a hash of the system text, a hash of the serialized tool definitions (which say the tools that were deferred), a hash of the Owner Context Block, the range of the Conversation rows that the request sent, and a hash of those rows as sent. It stores in full only the new tail: the Turn Context Block with the new input, the steps, the tool calls and results, the usage, and the outcome.
- **A Job Turn or a Part** has no Owner Context Block version and no range of Conversation rows: all its messages are the tail.
- **Step responses.** `trace_step_responses` keeps the messages that the model wrote in each step, as the next request sent them, with a hash. The request of a later step is the first request and the responses before it ([decision 0174](../decisions/0174-each-model-call-keeps-a-trace-that-can-give-its-request-again.md)).
- **Helper model calls.** The Model Gateway keeps a Trace in `model_call_traces` for each call whose caller writes no Trace: the Night Review, the Quiet Looks, the goal planning, the Reminder check, the look at a page, the Browser Task, the Compaction, Auto-review, and the style writer. The call that reads a document does it too. The row has the messages, the steps, the end, and the Event id. A file or a picture is a text with its type, size, and hash. A Browser Task keeps no goal, address, page text, or typed value. When the write fails, the work goes on and code writes a warning with no content ([decision 0176](../decisions/0176-helper-model-calls-keep-their-own-traces.md)).
- Code keeps each version of the system text, of the tool definitions of each Turn kind, and of the Owner Context Block under its hash. The retention step deletes a version that is not current when no Trace points to it.
- **Replay** builds the exact request from the stored versions and rows, in the form that the request had (the opening of a card status, the Stub of a removed input, no thinking of earlier Turns, but the kept thinking of the earlier steps of a job), and checks each part against its hash. It reports a part that changed or is missing, and never replaces it with the current one without a notice.
- **Retention.** Once a day, on the alarm that exists, with no model call, code deletes each Trace and each helper model call older than `traceRetentionDays` (30), each compacted row that was compacted longer ago than that value, and each [reason of a wake](own-work.md#one-reason-for-each-wake) that is older. The value cannot be below the floor of 7 days. A run that is attached to a [Feedback](#feedback) stays until the Feedback is closed.
- The clock of a compacted row starts at its Compaction. No Trace that is recorded after a Compaction points to its rows, so each Trace that exists can be replayed.
- **Trigger.** On `turn_traces`, an UPDATE aborts, and a DELETE aborts for a row newer than the floor.
- The Journal is never deleted.

### Forget

Forget is built ([storage and Forget](storage-and-forget.md)). Its contract is [decision 0089](../decisions/0089-forget-contract-and-storage-manifest.md).

What Forget deletes and redacts in the Conversation (the Summary and the rows of the forgotten Turns), in the Traces, and among the Owner Context Block versions is in [storage and Forget](storage-and-forget.md), with the reason of the guard for the Trace delete.

## Replaced Notes

A Replaced Note is a Note with a reference to the Note that replaced it (the column `replaced_by_note_id`). It is kept, and no text changes ([0114](../decisions/0114-night-review.md)). `Notes.replace` (`notes/note-replacements.ts`) makes one. No tool calls it. Only the [Night Review](schedules-and-proactivity.md#the-notes-to-compare) does.

- **No reader returns it.** `notes/note-reads.ts` owns the rule. Each read that gives Notes to a model, to a Script, or to the gate goes through its `recalled` functions: the search with its linked Notes, `notes` op `linked`, the Open Loops, the Summary open items, the reads by id, the Note labels of the gate, and the Notes of a Script. A count of Notes counts only Notes that the read can show. `storedRowOf` is the one read that also gives a Replaced Note, and only code that checks a state uses it.
- **A tool call that names it fails as an unknown Note**, for example an edit, a new link, or a new Schedule. Recall follows no chain.
- **Links.** The replacing Note gets each link of the Replaced Note that it does not have, with the earlier link date. The links of the Replaced Note stay stored.
- **Refusals.** Code refuses a replace, and writes nothing, when the Note would replace itself, when the old Note is already a Replaced Note, when the replacing Note is a Replaced Note (so no loop can exist), when the old Note has an open Open Loop, and when an active Schedule is about it.
- **Not a check.** A replace does not change the `lastCheckedAt` time of the two Notes. It appends the Journal Entry `NoteReplaced` in the same transaction.
- Its undo is in [receipts-and-undo.md](receipts-and-undo.md#what-can-be-undone), and its Forget is in [storage-and-forget.md](storage-and-forget.md#the-forget-plan).

## Known limits

- **Links of two Notes with one replacing Note.** When two Replaced Notes had the same link, only the first replace added it to the replacing Note. An undo of the first replace removes it there, also while the second replace stands.
- **A Schedule that comes back.** The Owner cancels a Reminder about a Note, a replace hides the Note, and the Owner undoes the cancel. The active Reminder is then about a Replaced Note. It still sends its text at its time, but a read by its Note id finds nothing until the undo of the replace.
- **`notes` op `search` finds words, not meaning** ([how it matches](#one-search-of-notes-and-files)). These limits stay:
  - A form of a word that changes its stem, such as "psa" for "pies" or "miesięcy" for "miesiąc", is found only when the model gives it too.
  - `Notes.search`, which code uses for its own work, matches exact words: first the Notes with all words, and then the Notes with only some of them ([#990](https://github.com/kacperborowieckb/billy/issues/990)). It misses a Note when each of its words has another ending than the query.
  - A Note with only some of the words can be about another topic. The model decides which Notes the question is about.
  - When the Notes with all words, as given or in any form, are all `owner` Notes, the places after them go only to `owner` Notes. So an unrelated `untrusted` Note that shares one word does not make the Turn `untrusted` ([#185](https://github.com/kacperborowieckb/billy/issues/185)). An `untrusted` Note with only some of the words, or with another form of one, is then missed, also in a Forget. When no Note has all words, or one of those that do is `untrusted`, an `untrusted` Note can enter the result.
  - An `owner` Note with only some of the words brings its linked Notes, and an `untrusted` one of them makes the Turn `untrusted`.
- **One Turn at a time.** `runTurn` is a scheduled job of the Agents SDK, not a detached call, so Turns keep their order. A long Turn delays the other jobs of the Personal Agent. A press on an Approval button is an RPC call and is answered at once ([approvals-and-trust.md](approvals-and-trust.md)).
- **Quotes.** An Owner message that arrives during the HTTP send of a reply can show above that reply with no quote. A Billy message can go out while the webhook of an earlier Owner message is still on its way, and the reply to that message can then have no quote. Code does not compare the Telegram send time with the Worker clock.
- **Typing after a Restart.** The wait after a Restart shows no typing until the next Turn starts. With a Quiet Gap of 5 seconds or more, a waiting Burst also needs its own typing repeat.
- **Compaction.** The estimate of 1 token for each 3 bytes is not a bound for every language. An error moves the moment of a Compaction, and it does not grow with the system text or the tools. A Summary a little over the limit can pass, and a Summary near the limit can be refused. A `compaction` call that needs more than 30 seconds fails as a timeout. The next check runs it again.
- A Turn starts `untrusted` while its request sends an `untrusted` row. The main Conversation stays `untrusted` until a Compaction sends each `untrusted` row to the `compaction` call only as a Stub and writes an `owner` Summary. Only the kept part after the cut can still hold an `untrusted` row. The reply rows of these Turns are `owner` ([0124](../decisions/0124-reply-row-trust-follows-its-own-run.md)).
- The facts of an `untrusted` row are not in the Summary. When the Owner needs one later, Billy reads it again with a tool, or the Owner tells it again.
- In an `untrusted` Turn, Billy does not keep its own step text, and it reads data again from Stubs.
- A Turn that was running when #1032 shipped has no recorded start reason. When its only carried source was an `untrusted` Routine and a reset or the step limit stores it, its stored form can keep its call ids and inputs. Later Turns still start `untrusted` from that Routine.
- The stored form of an `untrusted` Turn is longer than a Stub form, so the history grows faster and Compaction runs sooner. The prefix cache effect of this form is not measured.
- **Rollback.** An Entry kind that an older version cannot read stops recovery for that Owner after a rollback. A plan or a restart record is therefore an optional field on an Entry kind that each version knows (`ReplyPlanned`, `EventReceived`). An older version reads such a field as absent.
- A deploy that is rolled back and then upgraded again can leave `newest_message_id` out of date, so one reply can miss its quote.

## Why

- **One answer for each Burst.** A person often sends a thought in several short messages. One answer for each message floods the chat and can answer an outdated value. The Quiet Gap keeps the answer close to the last message, and the maximum wait keeps it bounded. See [0022](../decisions/archive/0022-chat-replies.md) and [0025](../decisions/archive/0025-restart-mid-turn.md).
- **Code decides the outcome.** A reaction is the lightest answer that still says that Billy did the thing. Code checks it after the loop with the whole Turn in view, so a reaction or silence never hides a failed change. See [0023](../decisions/archive/0023-reaction-outcome.md) and [0053](../decisions/archive/0053-quote-only-when-needed-and-react-to-acknowledgements.md).
- **New plan data rides on a known Entry.** An older version cannot read a new Entry kind, and a rollback would stop recovery for that Owner. See [0024](../decisions/archive/0024-reaction-plan-on-reply-planned.md).
- **The request is the stored Conversation plus a new tail.** The order system message, tools, messages makes each byte of the system message a key for all that follows. The measured prediction for an append-only request was a step 1 cache hit rate of about 96% in place of 49%, and Side Session work stays out of the main history. See [0033](../decisions/archive/0033-prompt-and-conversation-architecture.md).
- **Tool calls are pairs with a Stub as the result.** A model reads assistant text as its own words and copies their form. A tool result is data. Billy keeps its replies, because a short "Yes" refers to the last reply, and code controls the risk with the row mark. See [0038](../decisions/archive/0038-conversation-tool-history.md).
- **Compaction counts only the chat.** The input tokens that the provider reports cover the whole request. A fixed part larger than the limit would start a Compaction at nearly each chat Turn, and Billy would forget what the Owner wrote some messages before. See [0115](../decisions/0115-core-and-deferred-tools.md).
- **Code writes the open items of the Summary.** A model cannot count its tokens and kept ids in its prose, so each Summary grew. Thinking tokens count as output, so the call needs its own output limit. See [0035](../decisions/archive/0035-summary-open-items.md) and [0067](../decisions/archive/0067-compaction-output-limit.md).
- **A Trace points to rows that stay until retention ends.** A full copy in each Trace costs about 120 KB for each Turn and spreads the Owner's words into rows that Forget must find. See [0034](../decisions/archive/0034-architecture-review-changes.md).
- **Only code-set values leave the Personal Agent.** An error text of a model service or of Telegram can repeat what the Owner wrote. See [0045](../decisions/archive/0045-failed-turn-visibility.md).

## Files

Telegram `voice`, `audio`, `photo`, and PDF `document` messages are Files ([decision 0106](../decisions/0106-file-intake.md)). `caption` is the text of the message. The app upload takes the same kinds of File into the same intake ([Mobile Channel](mobile-channel.md#files)), and the rules below hold for both Channels.

- **Intake.** The Edge downloads the file with the Bot API, only for an active Owner, and passes the bytes to the Personal Agent with the Event. The Personal Agent keeps the File, then stores the Event. The Event id comes from the Channel update id, so a repeated delivery makes no second File and no second Event. A network error, a `429`, or a `5xx` of Telegram fails the webhook request, so Telegram sends the update again. Of a photo, code takes the largest size.
- **Not kept.** Over 20 MB code keeps no File. A permanent error of the download keeps none either. A `document` that is not a PDF is not downloaded. The reply says so in each case. Video, video note, and sticker messages are not read.
- **Pages.** Code counts the pages of a PDF at intake (`@cantoo/pdf-lib`). A PDF with no count, for example an encrypted or damaged one, gets the extract state `failed` with no extraction. A voice File with no duration gets `failed` too.
- **The extract** is made in the Turn that answers the Burst, before the model call. Code checks the limits (10 minutes of voice, 30 PDF pages) and then both windows of the Owner Cost Limit before each call. Each call writes a Usage row of the Model Task `file_extract`, also when it fails.
  - Voice and audio: Workers AI Whisper (`@cf/openai/whisper-large-v3-turbo`), priced for each audio minute.
  - Photo and PDF: one call of the `file_extract` route with the file as input, a fixed instruction of code, and no tools, priced for its tokens. A text that reaches the output limit of the model sets `too_large` and code stores no part of it.
- **Trust.** A voice message that the Owner recorded and did not forward is `owner`: its transcript joins the text of the Event, after the caption. Each other File is `untrusted` (a forwarded recording, an audio file, a photo, a PDF): its extract stays in the File row, reaches the model inside the Untrusted Content marker with the File text marker, and is never Owner words. A caption of a File that is not forwarded is Owner words, and code keeps it with the File. The caption of a forwarded File is not, and the File row does not hold it.
- **Routine entries.** In a Turn with untrusted File text and no Owner words, a `log` makes only drafts, which no query counts. Their confirmation waits for a tap. With a caption, the `log` call itself waits for a tap.
- **History.** The Conversation keeps a Stub in place of untrusted File text. It keeps an `owner` transcript as the words of the Owner. The model gets the extract in the Turn that answers it. An `untrusted` extract over 8000 characters is long: that Turn gets a Stub with the File id and the number of parts, and no text. An `owner` transcript is the words of the Owner and always enters in full.
- **Reading later.** The Owner can ask about a File in any later Turn. `files` op `find` finds Files by words in the name, the caption, or the extract (a full text index, `files_fts`, with [the same matching](#one-search-of-notes-and-files) as the search of Notes), by kind, and by day in the time zone of the Owner, and returns no text. The Trust Level of a File does not change this, because the result holds no File text. Each match has the page count when it is a PDF, so a Background Job knows the page ranges to read. `files` op `read` returns the stored extract by file id. For a long extract, the first call returns the number of parts and no text, and each later call returns one part of at most 8000 characters. No extractor runs. Both are `Read` tools, also in a Side Session. A part of an `untrusted` File comes with the Untrusted Content marker and the File text marker, so the run is `untrusted` and follows the File text rules. The result of an ended job that read outside text only from the web comes with the Untrusted Content marker and the sources of that job ([Background Jobs](background-jobs.md#messages)). `files` op `read` records the text read before the Turn can write. The raw file never reaches the model of a Turn.
- **Sending the original back** ([decision 0178](../decisions/0178-one-search-returns-notes-and-files-and-billy-can-send-an-original-back.md), part 5). `files` op `send_original` takes only a File id. Code sends the original of the File as a document to the chat of the Owner message that the Turn answers, so no input names a recipient. The bytes are the kept original: what the Owner sent, or a picture or a page copy that Billy made. The file name is the name of the File without the characters that a file name cannot hold, and with the extension when code knows the media type. It makes no second File. Only an Owner message Turn has the op: no Side Session, no Background Job, and no Turn after a tap. It is a `Read` tool, so it needs no tap, also after a read of `untrusted` File text, because it changes nothing and reaches only the Owner. The result says `sent` only after the Channel accepted the document. A File with no original (a text that a Background Job or the first look made), a missing original, and a refused send each give the model a failure that says that nothing was sent. When Telegram gives no readable answer, the File may be in the chat, so the failure says that the send is not confirmed. When several Files fit, the tool text tells Billy to send none and ask which one.
- **An unread File** has the extract state `too_large`, `failed`, or `pending`. Code adds its own sentence to the reply, so the reply needs text. At a reached Owner Cost Limit the reply is the limit text and that sentence, and code does not read the `pending` File later.
- **The name** of a File is written by code from the kind and the time, never from the text or the file name of the sender.
- **Tests.** `test/file-intake.test.ts` (recordings) and `test/file-documents.test.ts` (photos and PDFs) prove these rules through the Edge, the Durable Object, a scripted model, a fake transcription, and a recorded extractor model. `test/file-read.test.ts` proves the later read, the Stub, the parts, and the search. `test/file-send-original.test.ts` proves the send of the original in both Channels.

### One search of Notes and Files

`notes` op `search` also returns the Files that match, so the Owner does not have to say that the answer is in a file ([decision 0178](../decisions/0178-one-search-returns-notes-and-files-and-billy-can-send-an-original-back.md)).

- **When Billy searches.** A question about the own life of the Owner, or about what they told Billy, gets a search before Billy asks back, unless the Profile holds the answer. So "can I have a dog?" finds the rule about pets in a lease. With a rule that named only what the Owner told Billy, the real model did not search for that question ([#1375](https://github.com/kacperborowieckb/billy/issues/1375)).
- **The Files have their own limit** of 5, next to the Notes. A run that does not read Files, such as a look for a goal, gets only Notes.
- **A File is a pointer**: the fields of `files` op `find`, with `ownerCaption` when the File has one, and `matchingParts`, the numbers of the parts that match, with the part that has the most words of the query first. The list is empty when only the name or the caption matches. The result holds no File text, so it does not make the run `untrusted`. The model then reads one part with `files` op `read`, and the File text rules start there.
- **The caption** finds each File, also one with no extract, such as a PDF over 30 pages. Limits: a File from before the captions were kept has none, and in a Telegram album only the File that carries the caption is found by it.
- **Matching.** The model gives several words, with synonyms and the likely language of the text. Code matches each word and its other forms in English and in Polish, with no case and no accents, except that "ł" is not "l" (`word-forms.ts`). First come the rows with all words as given, then the rows with all words in any form, and then the rows with only some of them, up to the limit. Each group has the best match first. In the last group, a word as given counts more than another form.
- **Forget.** The Turn of the search holds the id of each File that it found. So a Forget of that File also redacts the Turn, as a Forget of a found Note does. A Note that the Turn wrote stays, unless the Turn read the File.
