# Triggers

The accepted design is [decision 0109](../decisions/0109-trigger.md), spec [#798](https://github.com/kacperborowieckb/billy/issues/798). Terms follow [CONTEXT.md](../../CONTEXT.md): Trigger, Trigger version, Wake, Trigger read, Fire key, and Trigger Turn.

This doc holds only the rules that are true in code. They come from a watch over records ([#802](https://github.com/kacperborowieckb/billy/issues/802)), the Owner controls and the end date ([#803](https://github.com/kacperborowieckb/billy/issues/803)), a watch over a connected service ([#804](https://github.com/kacperborowieckb/billy/issues/804)), failure in plain words ([#805](https://github.com/kacperborowieckb/billy/issues/805)), Forget and export ([#806](https://github.com/kacperborowieckb/billy/issues/806)), and a watch over a web page ([#829](https://github.com/kacperborowieckb/billy/issues/829), parent [#799](https://github.com/kacperborowieckb/billy/issues/799) Part C). The code is in `apps/agent/src/trigger`. Each later ticket of #798 updates it. The last section names the rules of [decision 0113](../decisions/0113-standing-permission-over-typed-effects.md) that are accepted and not built.

## Setup

- **In a job.** A Background Job can offer a watch: its `triggers` has only `set_up`, with no `act`, and `list` ([Background Jobs](background-jobs.md#changes-of-records)). A job can [wait](background-jobs.md#the-wait) for the next match of an active watch.
- **The tool.** `triggers` has the ops `set_up`, `list`, `pause`, `resume`, `change`, and `stop` ([Owner controls](#owner-controls)). It is in the tool set of the main Conversation, and `make_proposal` cannot offer it. `list`, `pause`, and `stop` are `Read`. `set_up`, `resume`, and `change` are `AlwaysAsk`, so no Grant and no Owner words skip the card.
- **Owner words.** Code refuses a setup when the Burst has no words that the Owner wrote, and in a Turn with no Burst. The stored goal is the text of the Owner's own messages of the Burst.
- **A suggested watch.** The one other origin is a Goal Job, which can suggest a page watch for a goal ([the suggested watch](goals.md#the-suggested-watch), [decision 0122](../decisions/0122-suggested-watch.md)). It has no card: the Brief, or a message of its own, asks with [Start], [Details], and [No]. Its Trigger has `goal_plan_id`, and its stored goal is the goal of the plan. After [Start], all rules of this page hold.
- **Input.** `label` (40 characters), `when` (120 characters, the end of "tell you when ..."), `script`, `endDay` (optional, a local `YYYY-MM-DD`), and exactly one of `sources` (`trackerIds`, `notes`, `fileExtracts`, at least one), `read` (`connection`, `tool`, `arguments`), or `page` (`url`).
- **Service read.** The call must be a `read` tool of a `ready` Connection whose Reviewed Profile has a poll rhythm. Its arguments must fit the cached input schema, and their JSON is at most 2,000 characters, so the card shows all of them. Code freezes the connection, the tool, the sent arguments, the Call Fingerprint, and the sign-in of the Connection in the Trigger version. A change that gives no new `read` freezes the same call again, so it takes the current Call Fingerprint and sign-in.
- **Page read.** The URL must be a readable `http` or `https` URL with no user name or password ([Page read](mcp-connections.md#page-read)). Code freezes it in the Trigger version as `{ kind: "page", url }`. A change that gives no new `page` keeps the frozen URL.
- **Page watch cap.** At most 10 `active` page watches for each Owner. A setup, a change to a page, or a resume over the cap makes no card, and the model gets the reason.
- **Dry run.** Before the card, code runs the Script once on the real data on the `load()` path of the Script runner, with one `script_run` Usage row, and records the reads for Forget as for `run_script`. A read or a Script that fails makes no card, and the model gets the failure. The failure message is left out when the data was `untrusted`.
- **[Look].** When the source rule asks for the read (an `untrusted` Turn, a Connection that is not a source, no text of another named source ([own accounts together](mcp-connections.md#own-accounts-together)), arguments that are not all Bounded values, and a read that the current version does not already hold), code reads nothing and makes a Look card: `Look at <service> now, to set up the watch "<label>"?` (or `to change`) with [Look], [Details], and [No]. Details show the exact read. For a page, the rule of `read_page` decides: in an `untrusted` Turn, a URL that is not a Found URL gets the Look card `Look at <host> now, to set up the watch "<label>"?`, also when its host is a Source Connection. Details show the host and the full URL, with each hidden character as its code point. The tap runs the code tool `look_for_watch`: it reads, runs the dry run, and drafts the Trigger card or the change card with no model call. The Owner words and the Trust Level of the asking Turn stay.
- **A failed Look** of a setup deletes the Trigger. A failed Look of a change deletes only the new version, and the watch stays as it is. Code tells the Owner in a plain line. A lost sign-in also gets the Reconnect button. The model gets no run for it.
- **Look card rules.** It is a normal Pending Approval with the expiry of an Approval, and it never joins a Batch. The card after it gets its own full expiry. A disconnect of the Connection expires both.
- **Proposed.** The Trigger and its version are stored as `proposed`, with the matches of the dry run as its first Fire keys. A `proposed` Trigger is never checked. A version that waits for [Look] has `awaits_look` and no dry run result, and no tap activates it. Code deletes a `proposed` Trigger that is older than the Approval expiry at the next setup, but not a suggested one, which has its own end.
- **The card.** The question is `Watch "<label>": tell you when <when>?` with [Start], [Details], and [No]. Details say what Billy reads (for a service: its name, the tool, and each argument; for a page: the host and the full URL), when it checks, the last day, what a fire does, and what the check finds now. A watch card never joins a Batch.
- **The tap.** [Start] makes the Trigger `active` with the Trust Level of the setup Turn and checks it once. For a service or page watch, [Start] and [Change] run the code tool `start_watch`, and code answers with one line and no model call.
- **End date.** 30 days after the setup, or 23:59 local time of `endDay` when the Owner asked for another end. A day that is not real or is in the past makes no card.

## Owner controls

- **Owner words.** Code refuses `pause`, `resume`, `change`, and `stop` when the Burst has no words that the Owner wrote.
- **List.** `list` gives each watch with `watchId`, label, "when" line, last day, and state: `active`, `paused`, or `ended`. A stopped watch and a watch that waits for its first tap are not listed.
- **Pause and stop** run at once with no card. A paused watch runs no check and keeps its Fire keys. A stopped watch runs no check, sends no held message, and cannot start again. A second pause or stop changes nothing.
- **Resume.** A watch of a service that is not `ready` makes no card: code asks for the Connect button. A page watch over the cap makes no card. The card asks the setup question with [Resume], [Details], and [No]. After a new sign-in, Details say that Billy reads the account that is connected now, and the tap binds the watch to that sign-in. It has no dry run, because the read, the Script, and the Fire keys do not change. After the tap, code checks, so a thing that appeared during the pause fires. A resume of an ended watch watches 30 days from the tap.
- **Change.** The call gives only what changes. It makes a new Trigger version with a dry run, and the card says what changes (name, "when" line, what Billy reads, last day, and that the check is new), with [Change], [Details], and [No]. The old version runs until the tap. The new version keeps the end date unless the call gives `endDay`; for an ended watch it is 30 days. The stored goal is the old goal and the words of the change. The Fire keys of the old version stay, and the matches of the dry run are added, so a thing that was told is not told again. The Trust Level never goes back to `owner`.
- **A stale card.** A tap on a `change` or `resume` card changes nothing when the watch got a new version or was stopped after the card.
- **Stop in words.** The Owner says "stop watching this", and the model stops the watch. A fire message has no Stop button ([0146](../decisions/0146-messages-show-no-receipt-lines-and-no-control-buttons.md)). A [Stop] of an earlier message still works: the tap stops the watch with no model call, and a second press says that it is already stopped.

## End

- At the end date, an `active` or `paused` watch becomes `ended`, and code runs no check.
- Code sends one line, `I stopped watching "<label>" after <days> days.`, with [Keep watching], to the Primary Channel, with a Write-back and no model call. Only Quiet Hours hold it. The line waits in `trigger_notices`; a send that fails is tried again after 5 minutes.
- [Keep watching] sets the end date to 30 days from the tap with no other change and checks again.
- A stop, a resume, or a change before the line was sent drops the line.

## Check

- **Record wake.** Database triggers on `notes`, `files`, `tracker_entries`, and a delete of `trackers` count a write for each `active` Trigger that watches that record. A replace of a Note and its undo count too, because the check then reads other Notes. A migration that rebuilds one of these tables must create the triggers again.
- **When.** Code checks a record watch before the reply Turn of a Burst with a File, at the end of each Turn that the Personal Agent takes, and on its alarm, which is due at once while a check waits. One record check runs at a time.
- **Poll.** A service watch is checked on the one alarm of the Personal Agent, after the due Schedules, one poll at a time. The rhythm is `pollSeconds` of the Reviewed Profile: Google Calendar 300 seconds (its MCP server allows 5,000 requests a day for the whole project), Notion 60 seconds, Gmail 1800 seconds (one search costs 10 of the 5,000 requests a day, [the calculation](../../apps/agent/src/mcp/profiles/README.md#fields)). Code sets the next poll before it reads, so a failed or dead check waits one rhythm.
- **Page poll.** A page watch is checked on the same alarm every hour. The model cannot change the rhythm. Code sets the next poll before it reads. A check reads only the frozen URL of the current version, which the Owner approved with the tap on [Start] or [Change], through the page read module, and gives the Script `api.readResult` with `text` (the Markdown as `read_page` gives it, with each image as its alt text, but not cut) and `data: null`. A page over 500,000 characters is `result_too_large`.
- **Approved read only.** A check sends the frozen call of the current version through the MCP Hub with the frozen Call Fingerprint and no new gate decision. It sends nothing when the Connection is not `ready`, the Connection got a new sign-in after the approval, the profile has no rhythm, the arguments no longer fit the tool, or the tool is no longer a `read`. The Hub sends nothing when the Call Fingerprint differs. There is no automatic re-pin.
- **No model.** The stored Script runs on the Script runner by the stable id `trigger:<Trigger id>:<hash of the Script, limits, entrypoint, and compatibility date>` over a Snapshot of the declared sources, or over `api.readResult` (`text`, and `data`: the structured result or the parsed JSON, else `null`) for a service. A result over 500,000 characters, an error result, and a Server Question are failed checks.
- **Result.** `{ values: [{ key, values }] }`: the matches, each with a Fire key (200 characters) and flat values. `noData` counts as no match. Intents are an `invalid_outcome`.
- **Usage.** One `trigger_check` Usage row for each Trigger and local day, at `scriptRunCostUsd`. For a page watch, code adds the Browser Run time of each check of that day to the row, at `browserRunHourCostUsd`. A reached Owner Cost Limit does not stop checks. A dry run read of a page writes one `page_read` row, as `read_page` does.
- **Journal.** A poll writes one `McpToolCalled` Journal Entry only when it fires or fails. A page check writes one `PageRead` Journal Entry (the host, the status, and the character count) only when it fires or fails. A dry run read of a page writes one each time.
- **Failure.** A failed check never fires and changes no stored Fire key ([Failure](#failure)).

- **The pause.** While the [Pause of own work](own-work.md) is on, no watch is checked, no fire runs, and no line is sent. After the resume, each active watch takes a [new first look](own-work.md#after-the-resume) that fires for nothing.

## A watch on mail

- A Gmail watch follows the rules of each service watch. Code has no rule for mail.
- **The search and the Script.** The model note of `search_threads` gives a form for one person and a form for all new mail. Both search 50 threads. The Fire key is the message id, and the values are the name (or the address) of the sender and the subject. A mail can have no name or no subject, and the Script then gives another text, because a missing value fails the check. So a mail stays a match when the Owner reads or archives it, and it is told once.
- **One person.** The search has the sender and a fixed start day, two days before the setup. The Script takes each message of that sender from the day before the setup on.
- **All new mail** ([#1079](https://github.com/kacperborowieckb/billy/issues/1079)). The search is `-from:me newer_than:4d`, so its window moves with each check. The Script takes each message from two days before today on, and no message with the label `SENT` or `DRAFT`.
- **Why the Script checks each message.** Gmail gives whole threads, so a new mail brings the older mails, the mails of other people, and the mails and drafts of the Owner in its thread. A Script that keys each message sends one alert for each of them. A thread also leaves the 50 newest and comes back with a new reply, so the form for all mail has a moving start day: an older mail in it is never a match again.
- **A reached request limit.** The one-day line of [Failure](#failure) comes only when the limit stays reached for 24 hours. Google starts it again each day, so a shorter stop is silent. Google documents an HTTP 429 for its limits for each minute, and no answer for the daily limit. An HTTP error fails the check as `failed`, and a tool error as `service_error`. Both try again at the next poll. A mail that came in that time fires at the first good poll.

## Failure

- **One account.** The tap approves a read of one sign-in. A new sign-in of the Connection, also after a disconnect, is a failure that does not fix itself. Billy cannot prove that two sign-ins are the same account, because not each service gives an account identity.
- **Failures that do not fix themselves** pause the watch at its next check and send one line. The watch runs no more checks.

| Failure kinds | Line after `I stopped watching "<label>": ` | Buttons |
| --- | --- | --- |
| `needs_sign_in`, `insufficient_scope`, `not_connected` | `I lost access to <service>.` | [Reconnect] |
| `account_changed` | `<service> was connected again, and it can be a different account. Ask me to resume it if this account is right.` | None |
| `unknown_tracker` | `a Tracker it watches was deleted.` | None |
| `definition_changed`, `not_a_source`, `not_a_read`, `input_unsupported`, `result_too_large`, `too_many_rows`, `script_threw`, `invalid_outcome`, `cpu_limit`, `subrequest_limit`, `network_blocked` | `my check stopped working.` | [Fix it] |

- **Buttons.** [Reconnect] is the Connect link of the service, in a message after the line. [Fix it] asks the Owner to reply "fix it", and the change then goes through the change card. The watch stays paused.
- **After a reconnect,** the `Connected <service>` message names each watch that is still paused. Only a tap on a resume card or a change card starts it again.
- **Failures that can fix themselves** (`timed_out`, `failed`, `service_error`, `page_unread`, `check_died`, and `script_threw` for a page watch) send no message. `page_unread` is a blocked, rate-limited, failed, timed-out, or empty page read. A service watch tries again at its rhythm. A record watch tries again after one hour, and also at the next write.
- **One day.** When no check worked for 24 hours after the first failed one, code sends `I could not check "<label>" since yesterday. I keep trying.` once. A check that works ends the period.
- **Three days for a page.** When no check of a page watch worked for 72 hours after the first failed one, the next failed check pauses the watch with `my check stopped working.` and [Fix it].
- **No false fire on a page.** The tool description tells the model that the Script must throw when it cannot find the value. A Script throw, a failed read, and a blocked page never fire and change no stored Fire key.
- **Delivery.** Each line goes to the Primary Channel with a Write-back and no model call. Only Quiet Hours hold it. A send that fails is tried again after 5 minutes. A line that is no longer true at the send is dropped.

## Fire

- **One speaker for what the Owner sends** ([#821](https://github.com/kacperborowieckb/billy/issues/821)). The Trigger Turn makes the offer or does the follow-up that the Owner asked the watch for. The reply Turn does not, unless the message of the Owner itself asks for it.
  - **A sent File.** After code reads the Files of a Burst, and before the reply Turn, code checks the woken record watches. The Turn context of the reply names each watch that has a fire from a check that read a File of the Burst. The fire message still comes after the reply.
  - **What the reply Turn keeps.** A Note or a Tracker entry is written during the reply Turn, so code cannot know the match before it. Only a standing rule in the instructions of the main Conversation tells the model to leave the follow-up to the watch. The Trigger Turn does not get this rule.
- **Edge fire.** A match fires when its Fire key was not in the matches of the last successful check. Code stores the keys of that check.
- **One Event.** In one transaction, code stores the keys, one `trigger_fires` row for each new key, and one `TriggerFired` Inbox Event for each, keyed by the Trigger id, the version, the key, and the number of the check.
- **Trigger Turn.** A Side Session run with the Model Task `trigger`. The input is the stored goal. The Run block has the label and the values of the match, marked as Untrusted Content when the fire is `untrusted`, and then the open Proposals ([proposals.md](proposals.md#prompt-rules)). The instructions ask the model to name the thing from these values. The tool set is that of a Scheduled Task Turn. It writes a Write-back with the kind `Trigger`.
- **A longer task.** When the follow-up needs more than one short run, the Trigger Turn gives it to a [Background Job](background-jobs.md#jobs-of-a-scheduled-task-and-of-a-watch) and sends no message. The goal of the job is the stored goal, and the match is data with its Trust Level and source. While the job runs, a new fire of the watch starts no second one. When the job waits for this watch, the fire wakes the job and gives no message of its own.
- **The Work Log.** The Trigger Turn gets what the earlier fires of the watch did and found, and it can add to it ([Work Log](work-log.md)). The Fire keys say which matches fired. The Work Log says what the runs found.
- **A Trigger Turn acts.** It is a run without Owner words. Its `Undoable` changes run with no tap up to the change limit, in place of a Proposal, when the source rule lets them, and the fire message names them ([What the Owner is told](receipts-and-undo.md#what-the-owner-is-told)). Other changes, and an `Undoable` change past the limit, stay Proposals ([Approvals and trust](approvals-and-trust.md#runs-without-owner-words)).
- **Trust.** A fire is `untrusted` when the check read a service, a page, or an `untrusted` row, or when the Trigger is `untrusted`. The Connection of a service read, or `page:<host>` of the frozen URL, is a Source Connection of the Trigger Turn, so a write in it becomes a Proposal. After a read of a service, the web is closed for the Trigger Turn ([mcp-connections.md](mcp-connections.md#the-web-after-private-text)). An `untrusted` File extract makes it a run that got `untrusted` File text.
- **Delivery.** One message in the Primary Channel. Only Quiet Hours hold it. The send Budget, the cost Budget, Mutes, and Merge do not apply, and it records no Outcome. A fire of a stopped watch sends nothing. A held fire of an earlier version uses the label and the goal of that version.
- **Plain line.** At a reached Owner Cost Limit, and when the Trigger Turn fails, code sends `Heads up: you asked to hear when <when>, and it happened ("<label>").` At a reached limit there is no model call.
- **A fire that starts a Stored Script** ([#914](https://github.com/kacperborowieckb/billy/issues/914)). A watch set up with `act {script, tools}` names a Stored Script in its Trigger version. A fire runs that Stored Script in place of a Trigger Turn, with the values of the match as data (`api.fire`) and no model call. One card sets up and changes both, and each change makes a new version of both. A failed run sends one plain line and changes no stored Fire key. The rules are in [Code mode](code-mode.md#a-trigger-fire-as-a-start).

## Trace

- A check that fires or fails writes a Trace with the task `trigger_check` (`trigger_check_fired` or `trigger_check_failed`): the Trigger id, version, Script, the service tool or `page <host>`, row ids, input hash, new matches, and failure kind. It never holds the path or query string of a page URL. A check that does not fire writes no Trace.
- A Trigger Turn writes a Trace with the task `trigger`.
- Each fire writes [one reason](own-work.md#one-reason-for-each-wake) for the Trigger. A check that does not fire writes none.

## Storage and Forget

- The sign-in of a Connection is `sign_in_id` in `mcp_connections`. A disconnect deletes it.
- **Stores.** Tables `triggers`, `trigger_versions`, `trigger_fire_keys`, `trigger_fires`, and `trigger_notices`, each in the storage manifest. A stopped Trigger keeps its rows until a Forget. All but `trigger_notices` have the export `rows`. The export path itself is not built ([Storage and Forget](storage-and-forget.md#the-manifest)).
- **Forget of a watch.** `forget_preview` takes `watchIds`. `triggers` `list` with `includeStopped` gives also the stopped watches, only for this. The preview names each watch. A plan of one watch and nothing else has no cap of Notes or Turns.
- **Forget of a named record.** A watch whose current version holds a forgotten id (in its sources, Script, read, label, "when" line, or goal) joins the plan, and the preview names it. So does a watch that came from a forgotten Goal Plan (`goal_plan_id`). A version that is not current and holds the id is deleted alone.
- **What goes.** All rows of the watch, with the frozen page URL in its versions; its Work Log; its jobs with their Traces and results; its check Traces; the Turns that made it, fired for it, or name its id; its Proposals; and its alerts that wait. Code cancels a waiting alert with its Event, so Quiet Hours release nothing.
- **A watch that only read a forgotten record** stays. Its fire records of that read are redacted: no Fire key, no values, and not the forgotten id. Code clears the stored dry run matches. An active watch checks again at once, which drops the Fire keys of what is gone. A paused or ended watch loses its Fire keys, so it can tell a current match once more.
- **A waiting alert of a watch that stays** is cancelled when its fire record is redacted. Code drops its Fire key, so a match that still exists fires again with data that is left.
- **After each Forget**, each watch that stays gets a new Dynamic Worker id (the column `forget_count`), so no module variable of its Script keeps a forgotten record. A check that started before the Forget stores nothing.
- **Check Traces** are not part of a Forget Plan, because a poll writes them at any time and the plan would change before the tap. The executor deletes each check Trace that holds a forgotten id.
- Code deletes a version that waits for a tap longer than the Approval expiry at the next setup or change. A [suggested watch](goals.md#the-suggested-watch) has its own end.

## Known limits

- The reply Turn leaves the follow-up to the watch only by what the model reads. Code removes no tool from it.
- A check keeps the ids of all records that it read, not of the record that matched. So a watch that fires for another thing in the same check as a sent File is named too.
- In Quiet Hours the reply makes no offer, and the offer of the watch comes after them.
- For a Note or a Tracker entry, a model that sees a match that the Script does not see can make no offer at all.
- A record watch that matched text of a forgotten record with no id keeps that Fire key until its next good check.
- A watch that fired more than 200 times can be forgotten only alone, one watch in a plan.
- A frozen read of a Trigger cannot move its time window, unless the service has a relative search term, such as `newer_than:` of Gmail. Only a page has relative dates in its frozen read ([Billy Pages](billy-pages.md#a-read-of-a-connected-service)).
- A read gives one result. A service that pages its result shows only the first page, so an item that moves off the page and back fires again.
- A Gmail search shows at most 20 threads, or 50 when the call asks for them, and at most 5 mails of each thread. A watched mail outside them is not seen. Google does not document which 5 mails it shows. [#1066](https://github.com/kacperborowieckb/billy/issues/1066) checks it on a real mailbox.
- A mail that goes to the Trash and comes back fires again.
- A watch on all new mail does not tell a mail that is more than two days old at the first good check, for example after a long pause. When more than 50 threads get a mail in that window, a mail that leaves the result and comes back fires again.
- The request limit of Gmail is for all Owners of the Instance. When it is reached, all mail work stops until midnight Pacific Time.
- A service that answers an error as a normal result looks like no match. The stored keys then leave, and the next good answer can fire again. The tool description asks the Script to throw on an unexpected shape.
- A Reconnect to the same account also pauses the watch until a tap.
- A Connection that got no sign-in since [#805](https://github.com/kacperborowieckb/billy/issues/805) has no `sign_in_id`. Its watches go on, and its next sign-in pauses them.
- An error of the Script runner itself that is not a timeout counts as `script_threw`, so it can pause a watch. The Owner hears it and can resume.
- A `TriggerFired` Event that code cannot handle is tried again each minute, so the fire is not lost.
- Each watch has its own poll. Many watches of one service can reach its rate limit; those checks fail and retry.
- The cap of page watches is checked when code makes the card. Two cards made before either tap can start an 11th page watch.
- The Source Connection of a page fire is the host of the frozen URL, not of the final URL after a redirect.
- A page watch reads the whole page each hour. A Script that matches text that is not the value (for example a price in an ad) can fire on it.

## Stored Scripts and Grants

Decided in [decision 0113](../decisions/0113-standing-permission-over-typed-effects.md) and built in [#909](https://github.com/kacperborowieckb/billy/issues/909), [#913](https://github.com/kacperborowieckb/billy/issues/913), and [#914](https://github.com/kacperborowieckb/billy/issues/914). A fire that starts a Stored Script is in [Fire](#fire).

- **Shared frozen-version model.** A Stored Script version uses the frozen read of a Trigger version, its dry run, and its condition Script runner, and the gate of a run takes the frozen version as a seam of the Call Runner ([Code mode](code-mode.md#stored-scripts)).
- **Grants in a Trigger Turn.** A call that a Grant covers under the rule of a run without Owner words runs through the Outbox, in place of a Proposal, and the Trigger message tells it ([Approvals and trust](approvals-and-trust.md#grants)). Text that the watched source wrote is model text, so a call with it stays a Proposal.
- **The card stays a Resource Grant.** It confines what the Trigger reads and does, and it gives no Standing Permission.
