# Proposals and Choices

The current rules for offers that wait for a tap of the Owner. Terms follow [CONTEXT.md](../../CONTEXT.md). The main reasons are in [Why](#why). The full reasons are in the archived records [0052](../decisions/archive/0052-proposals.md) to [0069](../decisions/archive/0069-short-action-forms.md) and [0083](../decisions/archive/0083-proposals-and-choices.md).

## Terms

- A **Proposal** is a Pending Approval that Billy offers without an Owner request. Nothing changes before a tap, at each Trust Level.
- A [card that code writes](#a-card-that-code-writes) has the stored form of a Choice Proposal, also when it answers a request of the Owner.
- It has two forms:
  - **MCP write Proposal.** A Side Session run sends one MCP write as a Proposal. It has Approve, Reject, and Details. In a Trigger Turn and a Scheduled Task Turn, an `Undoable` MCP write runs with no tap up to the change limit when the source rule lets it, and only the other writes become Proposals ([Approvals and trust](approvals-and-trust.md#runs-without-owner-words)). A write that a Grant covers under the rule of a run without Owner words waits in the Outbox in place of a Proposal ([Approvals and trust](approvals-and-trust.md#grants), [#909](https://github.com/kacperborowieckb/billy/issues/909)).
  - **Choice Proposal.** A call of `make_proposal` offers one to five Choices. Its Pending Approval has the kind `choice_proposal`.
- A **Choice** is one button of a Choice Proposal. It has a name that Billy writes and an ordered list of zero to 10 frozen tool calls, its **actions**.
- A Pending Approval that the gate makes for an approved call or its reply Turn is not a Proposal, also when it keeps the origin of a Side Session run. Another Turn drafted it.

## Who can offer

| Turn kind | MCP write Proposal | `make_proposal` | `withdraw_proposal` |
| --- | --- | --- | --- |
| Owner message Turn | no | yes | yes |
| Reply Turn after an answer | no | yes | yes |
| Scheduled Task Turn of an Owner-set Schedule | yes | yes | no |
| Proactive Turn (the Brief, a follow-up) | yes | yes | no |
| Compaction, the reviewer | no | no | no |

A Proactive Turn of a Schedule with `setBy: agent` has a fixed tool set that includes `make_proposal` ([0072](../decisions/archive/0072-prompt-origin-and-agent-run-tools.md)). A Scheduled Task Turn also gets `notes` op `open_loops`, so that it can offer to close stale Open Loops.

## The gate and the MCP write Proposal

- A **write** is a call that is not `read` and not `blocked` and that sends data to an outside destination.
- In a Side Session, `call_mcp_tool` uses the normal gate and the normal call classes.
- A write never runs without a tap. No Trust Level or call class changes this.
- In a Turn that can propose, the gate asks the Owner for a write at every Trust Level. The Approval is the Proposal. In an `owner` run this includes a `write` call and a `destructive` call of a service, and a call that a rule of the MCP Catalog raises.
- In a Turn that cannot propose, the gate denies a write with the reason of a `blocked` call. No draft and no review exist.
- The gate reads the current Trust Level of the run. A write in the same model step as the first untrusted result is decided with the level from before that step ([0029](../decisions/archive/0029-untrusted-tool-results.md)). The draft comes after the step, so the Pending Approval stores `untrusted`.
- A Side Session makes no Server Question for a direct call. A tap can make one, because the Owner is present.
- Local changes of a Side Session follow the gate rules of [approvals-and-trust.md](approvals-and-trust.md): an undoable local change runs with a Receipt item, and a follow-up runs with no Focus, because a Side Session has no Owner words. A `Lasting` local change cannot run in a Side Session: in a Turn that can propose it becomes a Proposal. The reason of a denied change tells the model that the Owner cannot undo it or that it stores a Standing Instruction, and that it can offer the change with `make_proposal`.

## make_proposal

### Choices and names

- One to five Choices. At least one Choice has an action. At most one Choice has no action: it is the "no" answer. Code adds no "no" button to a Proposal with two or more Choices.
- A name is cleaned as a Server Question label. Code refuses a blank name and a name over 32 characters, and never cuts a name.
- Two names of a Proposal differ after NFKC normalization and lowercase. Digits, spaces, and symbols count, so "Drop 1" and "Drop 2" differ.
- A name cannot look like a button of code: Approve, Reject, Details, or Decline. For this check, code compares only the letters, so a digit, a space, an accent, or a symbol does not make a name differ.
- A word of a name cannot mix Latin letters with Armenian, Cherokee, Coptic, Cyrillic, or Greek letters.

### Action tools

- Each local tool of an Owner message Turn is an action tool, and also `call_mcp_tool`. Code takes the list from the tool set, so a new tool needs no second list.
- A call is an action when it changes something. Code refuses a `Read` call, a `Blocked` call, and a call whose Owner tap is `InTheRun`.
- A Side Session has the same action tools, also a tool that the run cannot call directly. Code takes them from the tool set of a tap: the main Conversation tools with no Owner message Burst.
- A call with no context for a tap is refused at the draft with the reason of its tool. Example: `notes` op `add` in a Side Session has no Owner message as its source.
- A change of a style rule is never an action ([0076](../decisions/archive/0076-style-writer.md)).

### Action schema

- `actions.items` is one object with `tool`, a string `enum` of the action tools, and `input`, an object. The schema uses no `anyOf`, `oneOf`, `$ref`, or array size keyword. Code enforces the limits.
- The description of `input` holds two lines for each action tool: its name with the first sentence of its description, and its short form, for example `{noteId: string, reason: "done" | "dropped" | "replaced"}`. Code derives each form from the input schema of the tool. A string with a fixed form names it with the `title` of its schema.
- The description of `make_proposal` says that `notes` op `add` can be an action only in a Turn that answers an Owner message.
- For `call_mcp_tool`, the model gets the service tool schema from `find_mcp_tools`.

### Checks at the draft

- All checks of code come first, for all Choices. One refusal of a check of code refuses the whole call, stores nothing, and gives the model the reason.
- Code decodes each action with its tool. It refuses an input with a field that the form does not have. The reason names the tool and the wrong, missing, or unknown field, and repeats the form. Code redacts Operator secrets and cuts the field text at 500 characters.
- A tool can check and complete the input before code stores it. `call_mcp_tool` stores the Connection that code chose when the input names none. A call that cannot run now (unknown tool, wrong arguments, a Connection that is not ready) is refused with the reason of a direct call. A Connection that is not ready also gets the Reconnect button.
- Each action gets the checks of a Pending Approval: the check against stored data, the Operator secret rule, the Call Fingerprint, and the line size. A service action also gets its Short line, stored as `shortLine` of the action, and its Owner Summary rules ([0057](../decisions/archive/0057-calendar-approval-lines-name-the-event.md), [0081](../decisions/archive/0081-live-test-fixes-507.md)).

### Lines and buttons

- Code writes one line for each action and never cuts or hides one. All lines of a Proposal together have the limit of one Approval line (3,500 characters), or code refuses the Proposal.
- A tool can give a second code line for an action when its Approval line does not show each value. `notes` op `change` names the Notes that it links and unlinks. `schedules` op `set` names its Note and Open Loops and says when it sets a follow-up. A mute with no kind takes the kind of the Open Loops at the tap, and its line says so. The code line of `settings` with op `identity_preset` holds only the title of the preset.
- A Choice with no action gets the code line "Nothing runs".
- Code orders the actions of each Choice so that the calls to one Connection stand together, in the order of the first call to each Connection, before it stores them. The lines of two or more calls to one Connection stand under one header with the display name of the Connection, and with the date once when every timed line has the same local date ([0086](../decisions/0086-short-lines.md)).
- **Undoable calls:** keep a Note, log Routine entries, edit a Note, close an Open Loop, set, change, or cancel a Schedule, add or remove a Profile fact, set the time zone, mute or unmute proactive messages, change the Quiet Hours or the Budget, set the Identity Preset, and set the Detail Level. The gate reads the same declaration ([0075](../decisions/archive/0075-write-classes.md)).
- An action is **quick** when its call is undoable and sends nothing outside. A service action is never quick.
- When every action of every Choice is quick, the Proposal shows only its Choice buttons. Example: a mute of a whole kind of Open Loops. Otherwise code adds Details, and a Proposal with a single Choice also gets Reject.
- Button data holds only the Pending Approval id and the index of the Choice.
- Expiry: the default expiry, or the shortest expiry of a tool of an action when that is shorter. Expiry and buttons come from the Choices that stay.

## A card that code writes

A tool can make a card from its checked input (`codeOfferOf`). Its Pending Approval is a Choice Proposal with `cardText`. The mail card is the first one ([MCP Connections](mcp-connections.md#the-card-of-a-mail)), and the Form Card is the second one ([Browser](browser.md#the-form-card-and-the-send)). A tool can also give the time when the card ends (`expiresAt`).

- The model gives only the arguments of the tool. Code writes the text, the names of the Choices, and the frozen calls.
- Each Turn that can ask the Owner can make one, also in answer to a request of the Owner. In answer to the Owner and in a Background Job it does not count for the [limit](#draft-and-delivery) of Proposals. In a run that Billy starts it counts as each other Proposal.
- The card shows `cardText` in full. It has no Details and no Reject. The limit of one Approval line does not hold for it. In Telegram a long card continues in more messages, and the buttons are under the last part. When a part does not arrive, nothing waits for a tap.
- Code refuses a card that holds an Operator secret. It never changes the text of a card.
- An action can hold a `contentFingerprint`. The tool compares it with a new read right before the call.
- A Choice can hold `replies`: the words for a done, a failed, and an unconfirmed run. Code then sends these words after the tap, and no reply Turn runs.

## No review

A Proposal gets no Auto-review, at any Trust Level and in any Turn kind: the tap of the Owner decides it ([approvals-and-trust.md](approvals-and-trust.md#auto-review), issue [#695](https://github.com/kacperborowieckb/billy/issues/695)).

- Code removes each Choice of an `untrusted` Proposal with an action that stores a Standing Instruction whose text the Owner words do not hold ([approvals-and-trust.md](approvals-and-trust.md#standing-instructions)). The tool result names the button that is not offered and gives the reason. When no Choice with an action stays, code stores nothing.
- A Proposal has no reason line of a reviewer.
- The refusal limit of a Turn ([approvals-and-trust.md](approvals-and-trust.md#the-refusal-limit)) does not remove a Proposal of the step that reaches it, as it removes no other card of that step.

## Draft and delivery

- `make_proposal` has the call class `AlwaysAsk`. The gate stops it, and code drafts on the draft path of every Pending Approval ([0027](../decisions/archive/0027-actions-and-approval.md), [0028](../decisions/archive/0028-approval-requests-in-telegram.md)).
- The draft opens only when the Delivery of the run is `Sent` or `Unconfirmed`. A failed send, a failed model call, and a Restart delete the drafts.
- A Turn cannot end silent while a draft waits. A Side Session has no `stay_silent` and no `react`.
- **Limit.** `maxProposalsPerRun` (3) counts the drafts of both forms in each message and run, also in an Owner message Turn, where a [card that code writes](#a-card-that-code-writes) does not count. Over the limit, code refuses with its own reason and no draft exists.
- **Origin.** A Side Session Proposal stores the origin `SideSessionRun` with the Event of the run. A Proactive Turn stores the Event of its Proactive Message.
- Quiet Hours hold, fold, and merge decide before any model call. A held run drafts its Proposals when it runs after the hold. A merged Proactive Message is one run.
- A Proactive Message with Proposals counts as one send for the Budget.

## Write-back

- The Write-back line of a run gets one part for each Proposal of the run that waits: `proposed, waits for the Owner's answer: <Approval line>`.
- The Approval line is the code summary at the draft. It is never model text and holds no text of a server.
- Code reads the Pending Approvals of the run when it writes the Write-back, also on recovery. A deleted draft and an answered Proposal add nothing. A run with no Write-back adds no part.
- The Write-back is `untrusted` when one of its Proposals is `untrusted`.

## A tap

- A tap answers the whole Proposal. Only a tap runs a Proposal. A text message never runs one.
- An MCP write Proposal runs its stored call once, then the reply Turn starts in the main Conversation with the stored Trust Level.
- **Check-in.** Code drafts a Check-in as a Choice Proposal with the Choices Done and Skip (one `answer_check_in` action each) and Later and Tomorrow (one `snooze_check_in` action each), tools that only a tap runs. Merged Check-ins send one Proposal for each Check-in with one message. After its tap, code sends one code line and starts no reply Turn ([routines.md](routines.md)).
- **Coaching.** Code drafts the Choice Proposal of a coaching message and adds it to the text that the Proactive Turn writes; the model does not call `make_proposal`. A suggestion is one Choice with its frozen `change_routine` call, and "Not now" has no action. The Sunday review has Keep (no action), Lower the target, and Pause. A tap records the Outcome of the coaching message ([routines.md](routines.md#coaching)).
- A Choice runs its actions in order, with the stored inputs and Trust Level, with no model call. The call id of an action is the Pending Approval id and the action index. A Choice with no action closes the Proposal as a Reject does.
- The first action that fails, is not confirmed, or gets a Server Question stops the run. No later action runs. A run is never rolled back.
- **Storage.** The offer is one Schema value on the Pending Approval, with the index of the selected Choice. The table `proposal_action_runs` holds one row for each action that started. Code writes the row `started` in the transaction that records the answer or the result before it. After a Restart, a `started` row becomes `unconfirmed`, and no action runs again. An action with no row did not run.
- **Message.** After a run, each line of the selected Choice starts with its state: `Done`, `Failed`, `Not confirmed`, `The service asks`, or `Did not run`. The state comes before the line, so text in a summary cannot pass as a state.
- **Conversation.** The line names the selected Choice. For an `untrusted` Proposal it gives the number of the Choice, not the name. An answered Proposal is not an open item of the Summary.
- **Reply Turn.** It gets each call that ran and its outcome as completed steps. Its input names, with the code summaries, the actions that did not run.
- **Context of a tap.** In the main Conversation, code resolves each action with the tool of the drafting Turn and the Owner message Burst of the same origin. In a Side Session, code resolves it with the tool of a tap.
- **Trust of a tap.** An action of an `untrusted` Proposal marks its work as a direct call of an `untrusted` Turn does. A tap never makes outside text the text of the Owner.
- **Changed data.** Each action that changes a local record (a Schedule, a Note and its Open Loop, a Routine, or Routine entries) stores its Target Fingerprint at the draft. Before the first action of a tap runs, code reads the Target Fingerprint of every action of the Choice again. When one differs, or its record cannot be read, no action runs. Each such action ends as `Failed` with its reason, and each other action shows `Did not run`. The check comes before any change, so an earlier action of the same Choice can change the record of a later one ([#417](https://github.com/kacperborowieckb/billy/issues/417)).
- **Changed state during the run.** The tool resolves the stored input again. When it cannot run, the action fails with the reason and changes nothing.
- **Repeat.** `schedules` op `set` and `notes` op `add` write one record for a request of one Event. After a tap or an Approve of a direct call, an earlier record counts as done only when it still matches the line. A direct call with no tap keeps its own repeat rule. A close of an Open Loop counts as done only when it closed in the same Event with the requested reason.
- **Offered Schedule.** A `schedules` op `set` action follows the rules of a tap, not of the run. A call with Open Loops and no `ownerAskedForSchedule` is a follow-up, and its line says so. Each other offered Schedule is a Schedule of the Owner. Its prompt origin is `model_text` for a follow-up and `owner_asked` for an Owner Schedule ([0072](../decisions/archive/0072-prompt-origin-and-agent-run-tools.md)).
- **Service action.** It runs as an approved call: stored input, Call Fingerprint, and the confirmation argument ([0042](../decisions/archive/0042-confirmed-calls-and-failed-call-text.md)). A changed live definition fails it. A Server Question ends it as `asked`. The Owner gets the question with the reply Turn, and an answer runs only the call that asked.
- A due time in a line is a local time. A tap reads it in the time zone of the Owner at the tap.

## Withdraw

- `withdraw_proposal` takes the id of one `pending`, unexpired Proposal of either form, or of one `pending` Batch of the gate that the main Conversation drafted ([approvals-and-trust.md](approvals-and-trust.md#batch)). It cannot withdraw a Server Question or the single Approval of one call.
- Its call class is `Read`: no tap and no review, also in an `untrusted` Turn.
- A tap and a withdrawal both move the row only from `pending`. One wins. The loser changes nothing, and the model gets the reason.
- `withdraw_proposal` takes no [Form Card](browser.md#a-change-in-words-before-the-tap). Only new words to its job, or a stop of the job, close that card.
- Code writes the Journal Entry `ApprovalWithdrawn` in the transaction of the state change. The Conversation gets the Approval line after the stored form of that Turn, so the request prefix stays append-only. A withdrawal records no Outcome.
- After the model run and before Delivery, code edits the message to `Withdrawn` with no buttons. A Turn that resumes after a reset with no model step left edits it too. A later tap gets `This was withdrawn`, and code edits the message again.
- The open Approvals section of the Turn Context Block marks each Proposal and each Batch, with its id. It tells the model to do what the Owner asked in words with its own tools, also for a part of it and also after a yes, and then to withdraw it. A bare yes gets the request to tap. The line of an `untrusted` Batch names for each call only its id, its tool, and its status.
- **Code withdraws on a change of the same record** ([0087](../decisions/0087-batch-one-approval-for-the-waiting-calls-of-one-run.md), option b of #427). After the model run and before Delivery, code withdraws each open Proposal or Batch that has an action on the same record as a direct change of the Turn. A direct change is a call that ran at once and that is not the run of an Approval. A tool names its records: the Open Loop of a Note (`notes` op `close_loop`, `notes` op `change` with an Open Loop), a Schedule (`schedules` op `change` and op `cancel`), and for a call to a Connection the target of its `approvalRead` of the kind `Name`, for example the event. The withdrawal is the same as one by the model. A Turn that only reads, or that changes another record, withdraws nothing. This runs only in a Turn that has `withdraw_proposal`.

## Outcomes

- A tap on a Proposal of a Proactive Message records its Outcome in the transaction of the answer. A Choice with actions and Approve are `acted`. A Choice with no action and Reject are `replied`. The result of the run does not change it.
- An Approve or a Choice with actions changes an earlier `replied` to `acted`, with a second `ProactiveMessageOutcome` Journal Entry and a second `outcome` metric. A reader takes the newest one. Each other Outcome stays.
- A tap on an expired or answered Proposal records nothing new. A Proposal of the reply Turn or of an Owner-set Scheduled Task has no Proactive Message and records no Outcome.
- A tap proves delivery. After an unconfirmed send, a tap records the Proactive Message as sent, at the time the send started. It then counts for the Budget.
- A tap does not stop the connection of the next Owner message ([schedules-and-proactivity.md](schedules-and-proactivity.md#outcomes)). The Turn of a connected message does not replace the Outcome of the tap, also when the message was connected before the tap.

## Expiry and disconnect

- An expiry gets no message and no model call. A `pending` Proposal gets one reminder before it expires, except a Check-in card ([approvals-and-trust.md](approvals-and-trust.md#states-and-storage)). The next Brief lists each expired card, Proposals included ([0100](../decisions/0100-reminder-before-a-card-expires.md)), and can offer its change again with `make_proposal`.
- When a Connection is removed, each pending Pending Approval that names it expires, also a Proposal with one action that names it.

## Prompt rules

- The main Conversation and a Side Session each get their own rule set after the shared system text. Compaction and the reviewer get neither.
- **Main Conversation.** When the Owner asks for a change, the model does it with its own tool. It offers a change that the Owner did not ask for with `make_proposal` in the same reply, when a clear fix or a clear set of changes exists, for example an old Open Loop to close, a plan, or a set of writes to a connected service. It writes a text of its own before the call, because code adds only the buttons and what each one does. When the last step has no text, code sends the text of the step that made the offer (`personal-agent/offer-text.ts`), and the Conversation stores it one time, as the reply. A text of the last step always wins. It does not ask for a typed yes ([0088](../decisions/0088-offer-a-set-of-changes-with-one-button.md)). A change that another instruction tells it to make itself needs no Proposal. With no clear action, it asks or reports in text.
- **Side Session.** The model proposes when it read a concrete problem or the stored prompt asks for a change, it cannot make the change itself, and a clear fix exists. Otherwise it reports the facts. A change that it can make itself follows the other rules. It can also ask, when the work does not need the reply. It offers no new Note, because the run answers no message of the Owner, and offers the other change without the Note.
- A Proactive Turn offers to close a stale Open Loop.
- **Open Proposals in a Side Session.** The Run block of each Side Session Turn that can propose (a Scheduled Task Turn, a Proactive Turn, and a Trigger Turn) lists the open Proposals with the lines of the open Approvals section ([the first look](mcp-connections.md#the-first-look) lists only the ones with no outside text), and tells the model not to offer a change that a line holds, also when another instruction tells it to offer it ([#433](https://github.com/kacperborowieckb/billy/issues/433)). It lists no other Pending Approval, and it has no withdrawal rule, because a Side Session has no `withdraw_proposal`. The Turn that writes a coaching message gets no list, because code drafts its Proposal. An `untrusted` line makes the run `untrusted`.
- The model uses a button for each yes or no decision, and says that an offered change waits for a tap.
- To cover a whole kind of Proactive Message, the agent offers it with a button and saves the default in the same Turn ([0019](../decisions/archive/0019-proactivity.md)).
- The reason after `ask` in an `untrusted` Side Session tells the model to offer the change when the fix is clear. The reason after `refuse` tells the model to make no offer.
- The shared system text names the buttons, both forms, a tap, the limit of one message, and `withdraw_proposal` with its input. How to fill a Choice, and that the related changes of one decision go in one Choice, is only in the description of `make_proposal`.
- The voice card: code sends it at the end of the onboarding, and the model sends it with `offer_voices` when the Owner asks for the voices. Code writes the card. It is a code offer whose Choices name actions of another tool, `settings` ([Identity and voice](identity-and-voice.md#the-voice-card)).

## Known limits

- No real model run measured when a real model offers in a Side Session.
- The model can set `ownerAskedForSchedule` in an offered call that the Owner did not ask for. That Schedule then runs in Quiet Hours and does not count against the send Budget.
- The schema of `make_proposal` adds input tokens to each Side Session, which count against the daily token Budgets. A short form holds no field descriptions, so a Side Session does not see them for a tool that it does not have.
- A Side Session lists only open Proposals. It does not see a Batch or a single Approval of an Owner message Turn, so it can offer a change that such a card still holds.
- Only an instruction stops a Side Session from a second offer of the same change. Code does not compare a new draft with the open Proposals.
- A run that resumes after a reset sends the recorded Run block, but it reads the file text mark from the Proposals that are open at the resume. When the Owner answered a listed file text Proposal in between, the run loses that mark.
- No check of code or of a model compares the name of a Choice with its action. The name is model text. The tap and the code lines are the protection.
- Owner Summary reads run one action after the other. A slow service holds the Turn for each action.
- A tap compares only local records. A call to a Connection keeps its Call Fingerprint check, but a tap does not check the data of the service that its line names. A Profile entry, a preference, and a new record have no Target Fingerprint.
- A Proposal that was stored before the Target Fingerprint has none, so its tap does not check.
- An action that sends data outside records its result after its work. A reset between the two gives `unconfirmed`. An action of a Connection that needs a new sign-in at the tap sends nothing and ends as `failed` with the reason "The call was not sent".
- The Conversation entry of an `untrusted` MCP write names `call_mcp_tool`, not the service tool.

## Why

- **A tap is the one way to run an offer.** The Owner is not present at the draft, so a write that no person saw must never run. A Proposal arrives unasked and looks like a recommendation of Billy, so an offer that outside text planted works like phishing. The code lines show what a tap does, and the tap is the check. A review of a Proposal is gone, because a Proposal needs a tap anyway ([0052](../decisions/archive/0052-proposals.md), [#670](https://github.com/kacperborowieckb/billy/issues/670)).
- **Code says what a tap does.** The model writes only the name of a Choice. A name that says one thing and an action that does another is the main risk, so the code lines under the name say what the tap does ([0061](../decisions/archive/0061-auto-review-of-choices.md), [#670](https://github.com/kacperborowieckb/billy/issues/670)).
- **One tool definition for a direct call and an action.** One list and one resolve path keep the line that the Owner sees true, and a new tool gets a button with no second change ([0062](../decisions/archive/0062-local-changes-as-actions.md), [0065](../decisions/archive/0065-side-sessions-offer-choices.md)).
- **Check every line before the first action.** The Owner taps on the lines that they read. A tap that changes data that differs from its line can cancel or close the wrong thing. One check before any change keeps a Choice whose later action follows an earlier one valid ([#417](https://github.com/kacperborowieckb/billy/issues/417)).
- **Stop at the first action that does not end as done.** The actions of one Choice are related, and a service call cannot be rolled back. One run row for each started action makes recovery exact ([0058](../decisions/archive/0058-choice-proposals.md), [0060](../decisions/archive/0060-choice-with-several-actions.md)).
- **Short action forms.** The full input schemas made `make_proposal` about 4,700 of 11,900 tool definition tokens. The short forms cut it to about 1,500 with no loss in the real model `proposal-*` runs ([0069](../decisions/archive/0069-short-action-forms.md)).
- **Withdraw is `read`.** Closing an offer is the safe direction, so it needs no tap and no review ([0063](../decisions/archive/0063-withdraw-a-proposal.md)).
- **Rejected:** run an `owner` Side Session write at once, review in the gate (a write in the first step that reads outside text would get no review), draft only after `allow` (the reviewer asks for each unasked change), one review of the whole call, a code "no" button, and a code withdrawal on each text message ([0083](../decisions/archive/0083-proposals-and-choices.md)).
