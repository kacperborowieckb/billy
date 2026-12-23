# 0109: A Trigger checks a source with code and no model, and one tap approves what it reads

Status: accepted

Partly superseded: [0113](0113-standing-permission-over-typed-effects.md): the Trigger version model becomes the shared frozen-version model of Stored Scripts. A Trigger version can name a Stored Script in place of a Trigger Turn as its fire action, and the `Undoable` changes and the Grant-covered calls of a Trigger Turn run in place of Proposals. [0122](0122-suggested-watch.md): section 4: a Goal Job can suggest a page watch with no Owner words, and only the tap on Start in the Brief starts it. [0133](0133-any-wake-starts-the-one-job-engine-and-tools-come-from-facts.md): section 5: a Trigger Turn can run Scripts and can start a job. Section 10: the stored goal is the consent for that job.

Date: 2026-12-10

Issue [#800](https://github.com/kacperborowieckb/billy/issues/800), spec [#798](https://github.com/kacperborowieckb/billy/issues/798), umbrella [#565](https://github.com/kacperborowieckb/billy/issues/565) (phase 3). The repository owner grilled the spec on 2026-12-10. A rule that the spec does not decide has the mark "chosen in this record". Terms follow [CONTEXT.md](../../CONTEXT.md).

This record has no code. Its rules are accepted but not true in code until the tickets of #798 are built. [Triggers](../areas/triggers.md) says which rules are built. This is step 4 of [0107](0107-code-mode-and-read-only-compute.md).

It follows these records:

- [0089](0089-forget-contract-and-storage-manifest.md): the storage manifest and Forget.
- [0090](0090-owner-cost-limit.md): the Owner Cost Limit.
- [0104](0104-grants.md): Grants.
- [0106](0106-file-intake.md): Files.
- [0107](0107-code-mode-and-read-only-compute.md): code mode, the Script runner, and the Call Runner.
- [0108](0108-background-job.md): Background Jobs.

The section [What this changes in earlier records](#what-this-changes-in-earlier-records) names each rule that it changes.

## Facts that the decision uses

- The Owner asks for watches: "tell me when a new invoice PDF arrives and propose a Reminder for its due date", "ping me if my sleep average falls below 6 h this week", "tell me when a meeting with Ana appears in my calendar".
- A Schedule acts at a time. A Scheduled Task that checks each hour runs a model each time. That is expensive and slow, and it puts the model in a repeated loop ([0107](0107-code-mode-and-read-only-compute.md), principle 8).
- **Dynamic Workers price** ([Cloudflare pricing](https://developers.cloudflare.com/dynamic-workers/pricing/), read on 2026-12-10). A unique Dynamic Worker is its id and its code, and it is counted once each day, for 0.002 USD after the 1,000 a month that the account includes. `load()` counts each run. Requests and CPU time have the normal Workers price.
- **`LOADER.get(id, callback)`** ([API reference](https://developers.cloudflare.com/dynamic-workers/api-reference/), read on 2026-12-10) caches the worker by its id, so the callback must give the same content, `env` included, for the same id. A warm isolate can serve a later call, with no guarantee.
- **MCP resource subscriptions** (a push wake), checked on 2026-12-10:
  - **Google Calendar: no.** `https://calendarmcp.googleapis.com/mcp/v1` answered `initialize` (protocol 2025-06-18) and `server/discover` (2026-07-28) with no sign-in. Both declared only `{"tools":{"listChanged":false}}`, with no `resources` capability. The [Calendar MCP guide](https://developers.google.com/workspace/calendar/api/guides/configure-mcp-server) lists only tools.
  - **Notion: none documented, and not confirmed from the server.** `https://mcp.notion.com/mcp` answers 401 with no sign-in, so its declared capabilities were not read. The [supported tools](https://developers.notion.com/guides/mcp/mcp-supported-tools) page and the [client guide](https://developers.notion.com/guides/mcp/build-mcp-client) name no subscriptions.
  - Protocol 2026-07-28 replaces `resources/subscribe` with `subscriptions/listen` ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)).
  - So both services get a poll.

## Decision

**The model writes the condition once, the Owner approves what it reads, code checks, and the model runs only on a fire.**

### 1. Terms

- **Trigger**: a watch that the Owner approved. Code checks a source with no model and fires when its condition becomes true.
- **Trigger version**: what one approval froze: the Trigger read, the condition Script, the wake, the end date, the label, the "when" line, and the stored goal.
- **Wake**: when code checks. It is a record wake or a poll.
- **Trigger read**: what code reads before each check.
- **Fire key**: the key that the condition Script gives to a match, so that the same thing does not fire twice.
- **Trigger Turn**: the one model run of a fire.

### 2. Shape

- **A new primitive next to Schedule.** A Trigger is not a Routine member and not a Schedule with one more field. A Routine owns no Trigger.
- **Four parts:**
  1. **Wake.** A record wake checks after a write of a watched record kind in the Personal Agent. A poll runs on the one alarm of the Personal Agent at the rhythm of its source.
  2. **Trigger read.** For records, a Snapshot of the declared sources, as for a Script run. For a service, one frozen MCP `read` call (tool and arguments) through the MCP Hub.
  3. **Condition Script.** A Script (origin `model_code`) that the model writes at a setup or a change. The Trigger version stores it, and code runs it on each check with no model. It reads the Snapshot or the result of the Trigger read, and it returns a list of matches. Each match has a Fire key and typed values. It never builds a read, and it returns no Intents.
  4. **Fire action.** One Trigger Turn ([section 5](#5-fire)).
- **Each setup or change makes a new Trigger version.**
- **The check runs on the Script runner** with the limits, `globalOutbound: null`, and the Script failure kinds of 0107, and by a stable id: `LOADER.get(<Trigger id and version hash>)`.
- **The data of a check enters per call** (chosen in this record). The Snapshot or the read result, the current date, and the time zone reach the Script as an argument of the call, never through `env` or `props`, because `get()` keeps the first ones. The Trigger id is unique across Owners, so no Owner reaches the worker of another.

### 3. Sources

- **First sources:** Tracker entries, Notes, new Files (their Extracts), and MCP `read` calls of the MCP Catalog (now Google Calendar, Notion, and Gmail).
- **Web Search is not a source.** A snippet is not a fact, and a fire on it is a false claim. A price watch waits for Browser read ([#799](https://github.com/kacperborowieckb/billy/issues/799)), and the exit criterion of #565 moves with it.
- **A Trigger read is frozen.** The card shows it in plain words: the service and what it searches. The tap approves that exact read for each check of that version. Any change of the read is a new version with a new card. A check never uses a read that the Owner did not approve.
- **A check does not ask the gate again** (chosen in this record). The Trigger read enters the Call Runner with the Owner's tap on the card and runs on the approved path, as a call after an Approval tap does. So it is not a bounded read ([0093](0093-bounded-read-adds-no-source.md)).
- **The MCP Hub checks the Call Fingerprint** on each check, as for each call. A changed definition is a permanent failure ([section 8](#8-failure)).
- **Every MCP result is Untrusted Content.** A fire whose check read a service is `untrusted`, and the Connection is a Source Connection of the Trigger Turn.

### 4. Setup and consent

- **Only the Owner message Turn can set up** (the `set_up` op of the `triggers` tool; the op name is chosen in this record). Code refuses a setup when the Burst has no Owner words.
- **Every setup and every change waits for a card.** There is no path with no card, as there is for a Routine: the Owner cannot read the code, and it runs for weeks with nobody watching.
  - The card is one question, for example `Watch "Invoice emails": tell you when a new invoice PDF arrives?`, with [Start] [Details] [No].
  - Details say in plain words what Billy reads, how often, until when, what a fire does, and what the check finds right now.
  - The card is a Resource Grant, as the Manifest card is. It confines what the Trigger reads and does, and it gives no Standing Permission.
  - The setup, the change, and the resume have the call class `AlwaysAsk`, so no Grant and no Owner words skip the card (chosen in this record).
- **Dry run.** Before the card, code runs the Script once on the real data. Details show the result in plain words, for example "Right now: no new invoice PDF". A Script that fails the dry run makes no card, and the model gets the failure (chosen in this record).
- **The dry run read follows the gate** (chosen in this record). It is a `Read` call of the setup Turn, so the source rule applies to it. When the rule asks the Owner for it, there are two cards:
  - First, code asks to look: [Look] [Details] [No]. Details show the exact read. Nothing is read before the tap.
  - After the tap, code runs the read on the approved path, runs the dry run, and sends the Trigger card, with no model call. The setup keeps the Owner words and the Trust Level of the setup Turn.
  - So each Trigger card has a dry run result.
- **The stored goal is Owner words.** Code takes the text of the Owner's own messages of the Burst, as for a Background Job. The model writes no stored instruction, so a Trigger stores no Standing Instruction of the model.
- **The label and the "when" line** follow the label rules of a Routine: a length cap, the Untrusted Content marker for the model, and plain text for the Owner.
- **The Trust Level of a Trigger** is the Trust Level of its setup Turn. It never goes back to `owner`, as for a Routine.

### 5. Fire

- **Edge fire with a Fire key.** A match fires when its Fire key was not in the matches of the last successful check. A key fires again only after it left the matches. Code stores the keys of the last check. A failed check changes no stored key and never fires.
- **The first result is the baseline** (chosen in this record). The keys of the dry run of a version are its first stored keys, so what the card showed does not fire.
- **One Event for each fire.** A fire enters the Inbox as a `TriggerFired` Event, keyed by the Trigger id, the version, the Fire key, and the first check that saw it, so a repeated alarm makes no second Event.
- **Trigger Turn.** A fire starts one Side Session run with its own system text.
  - Its Run block holds the stored goal, the label, and the values of the match.
  - It writes one message and can make Proposals (`make_proposal`, and an MCP write as a Proposal), with all rules of a Side Session. It has no `run_script`.
  - Its tool set is that of a Scheduled Task Turn, so it has no tool that changes local data (chosen in this record).
  - It is `untrusted` when its check read a service or an `untrusted` row, or when the Trigger is `untrusted`. A check that read an `untrusted` File extract makes it a run that got `untrusted` File text ([0107](0107-code-mode-and-read-only-compute.md), principle 3).
  - It writes a Write-back.
- **A failed Trigger Turn** sends the plain alert line of [section 7](#7-timing-and-cost), so a fire is never silent (chosen in this record).
- **Proactive gate.** Only Quiet Hours hold a Trigger message, also the lines of this section and of [section 8](#8-failure) (that the failure and end lines count as Trigger messages is chosen in this record). The send Budget, the cost Budget, Mutes, and Merge do not apply, and no fire folds into the Brief, because the Owner asked for the watch. Each fire message has a Stop button.
- **A Trigger message** goes to the Primary Channel. It records no Outcome and does not count toward the send Budget (chosen in this record).

### 6. End date and Owner controls

- **End date.** The default is 30 days. The Owner can ask for another end in the setup words. At the end, code sends one plain line, for example `I stopped watching "Invoice emails" after 30 days.`, with [Keep watching], which sets a new end date with no other change (chosen in #798, not grilled).
- **The `triggers` tool** of the Owner message Turn has the ops `set_up`, `list`, `pause`, `resume`, `change`, and `stop`.
  - `list` is `Read`.
  - `pause` and `stop` run in Owner words with no card, because they only reduce what runs. Their call class is `Read`, as for the start of a Background Job: they change only Trigger state. Code refuses them for a Burst with no Owner words (class and refusal chosen in this record).
  - `resume` and `change` wait for the card. A change shows a dry run and what changed, and the old version runs until the tap (chosen in this record).
- **The Stop button** of a fire message stops the Trigger by an Owner tap.
- **A stopped Trigger** runs no check, sends nothing more, also no held message, and cannot resume. A paused one runs no check and keeps its Fire keys (chosen in this record).

### 7. Timing and cost

- **A record wake** runs the check at once after the write.
- **A poll** runs at the shortest rhythm that the service allows. The rhythm is a field of the Reviewed Profile, which the Operator takes from the documented rate limit of the server. The first target is 1 minute. A server with no rhythm in its profile is no source (chosen in this record).
- **Push is a later wake kind** behind the same seam, for the first source that supports it. Push for Gmail or Calendar needs the watch API of the provider, outside MCP.
- **Usage of checks.** Code writes one Usage row with the task `trigger_check` for each Trigger and local day, at `scriptRunCostUsd` (0.002 USD).
- **Usage of fires.** A Trigger Turn writes Usage under a new Model Task, `trigger`.
- **No count caps.** The bounds are real limits: the Owner Cost Limit counts each check day and each Trigger Turn, the rate limit of a service sets its poll rhythm, and the Fire key stops repeated fires.
- **At a reached Owner Cost Limit, checks go on.** A fire makes no model call: code sends a plain line from the card, for example `Heads up: a new invoice PDF arrived ("Invoice emails").`, with no word about cost. The Owner already gets the notice of 0090.
- No message to the Owner names an amount.

### 8. Failure

- **A failure that does not fix itself pauses the Trigger at once** and sends one plain line with buttons:
  - The Connection needs sign-in, or the Owner disconnected it: `I stopped watching "Invoice emails": I lost access to Notion.` [Reconnect] [Stop].
  - A watched record was deleted: `...: the note it watches was deleted.` [OK].
  - The service changed its tool (Call Fingerprint), or the Script failed (`script_threw`, `invalid_outcome`, `cpu_limit`, `subrequest_limit`, `network_blocked`): `...: my check stopped working.` [Fix it] (starts a change in the chat) [Stop].
  - A Snapshot over `scriptSnapshotMaxRows` counts as a broken check (chosen in this record).
- **A new sign-in of the Connection** after the approval also pauses the Trigger, because it can be a different account (chosen in [#805](https://github.com/kacperborowieckb/billy/issues/805)). Rejected: a compare of account names, because not each service gives one, and a name does not prove an account.
- **A failure that can fix itself** (a server error, a network error, a timeout) retries at the next wake with no message. Only when no check worked for a full day, code sends `I could not check "Invoice emails" since yesterday. I keep trying.` [Stop], once for each such period ("once" is chosen in this record).
- A failed check never fires.
- No line uses a technical word: no failure kind, no "Script", no "MCP".

### 9. Storage, Forget, and Trace

- **Stores:** the Trigger row, its versions, the Fire keys of the last check, and the fire records. Each is in the storage manifest with a Forget treatment and an export path.
- **Forget of a Trigger** deletes all of it, cancels its open Proposals, and removes a Trigger message that waits for the end of Quiet Hours.
- **Forget of a record that a Trigger names** stops the Trigger. **Forget of a record that a Fire key or a fire record names** redacts it. As for a Script run, code keeps the ids of the records that a firing check read (chosen in this record).
- **Trace.** Each check that fires and each failed check writes a Trace record: the Script version, the row ids or the read result id, a hash of the input, the matches, and the failure kind. A check that does not fire writes no Trace, only the state of the last check, so polls do not fill the Trace store (chosen in #798, not grilled). A Trigger Turn writes a Trace as each Turn does.

### 10. A Background Job from a fire (designed, built later)

- The start function of a job gets the origin `trigger`.
- The consent rule: the card of the Trigger names the job, the tap on that card is the consent, and the job goal is the stored goal, with the match values as data.
- A job that a fire starts follows all rules of 0108: a tap for each change, its limits, and the maximum of running jobs.
- It needs its own ticket.

### 11. Order of the tickets

1. This record ([#800](https://github.com/kacperborowieckb/billy/issues/800))
2. The Script runner runs a Script by a stable id, with no change of behavior ([#801](https://github.com/kacperborowieckb/billy/issues/801))
3. A watch over records, end to end ([#802](https://github.com/kacperborowieckb/billy/issues/802))
4. Owner controls and the end date ([#803](https://github.com/kacperborowieckb/billy/issues/803))
5. A watch over a connected service ([#804](https://github.com/kacperborowieckb/billy/issues/804))
6. Failure in plain words ([#805](https://github.com/kacperborowieckb/billy/issues/805))
7. Forget and export of all Trigger stores ([#806](https://github.com/kacperborowieckb/billy/issues/806))
8. Proof in a real Instance and smoke Evals ([#807](https://github.com/kacperborowieckb/billy/issues/807))

## What this changes in earlier records

- [0107](0107-code-mode-and-read-only-compute.md), for a condition Script only. The rules for `run_script` stay.
  - **Section 10 (Usage).** "Each run writes one Usage row" becomes one `trigger_check` row for each Trigger and local day.
  - **Section 10 (Owner Cost Limit) and principle 7.** A check goes on at a reached window.
  - **Section 10 (Trace) and principle 10.** A check that does not fire writes no Trace.
  - **Principle 2 (a free-text read is an Intent).** A Trigger read is a frozen read that the Owner approved on the card, so a check runs it with no Intent and no new tap.
  - **Section 1 (a Script runs once).** A Trigger version stores its Script, and code runs it on each check.
  - **Sections 4 and 5.** A check uses `get()` with a stable id, not `load()`, and its data enters per call, not through `props`.
  - **Section 3 (step 4) and section 6 (result type).** A condition Script returns matches, not an Intent. The Trigger Turn proposes changes.
- [0108](0108-background-job.md), **section 4 (An origin).** Adds the origin `trigger` and its consent rule ([section 10](#10-a-background-job-from-a-fire-designed-built-later)). Built later.
- The proactive gate ([Schedules and proactivity](../areas/schedules-and-proactivity.md#the-proactive-gate)): for a Trigger message, only rule 2 (Quiet Hours) applies. Rules 1 (muted), 4 (Brief soon), 5 (send Budget), and 6 (cost Budget), the fold, and the Merge do not. The rule that Quiet Hours apply only to Proactive Messages and the card reminder ([Quiet Hours](../areas/schedules-and-proactivity.md#quiet-hours)) gets the Trigger messages as one more case.
- [0090](0090-owner-cost-limit.md): adds a check before each Trigger Turn, with the plain line at a reached window. The Usage of checks still grows at a reached window.
- [0101](0101-one-call-class.md): adds to `Read` the pause and the stop of a Trigger, and to `AlwaysAsk` its setup, change, and resume.
- [0089](0089-forget-contract-and-storage-manifest.md), [0093](0093-bounded-read-adds-no-source.md), [0103](0103-no-tool-exceptions-in-the-gate.md), and [0104](0104-grants.md): no rule changes.

## Why

- **Code checks, the model does not.** A check each minute with a model would cost far more than the thing is worth. One Script for each Trigger costs about 0.002 USD a day.
- **A card for every setup and change.** The Owner cannot read the code, and it runs for weeks with nobody watching. A card with a plain question and the result of today is what a non-technical Owner can judge.
- **A frozen read.** An approval of "what Billy reads" means something only when the read cannot change. It also stops outside text from steering a later read.
- **A Fire key** gives one message for each thing, also when the condition stays true for days.
- **Only Quiet Hours.** The Owner asked for the alert. A Budget or a Mute that holds it would make the watch useless.
- **A plain alert at the cost limit.** A watch that goes silent for a reason that the Owner did not choose is worse than a short line.
- **Plain failure lines.** A watch that dies in silence looks the same as a watch with nothing to say.

## Rejected options

- **A Scheduled Task that checks each hour.** A model run for each check: expensive, slow, and a model in a loop.
- **A Routine member, or a Schedule with a condition field.** A Routine is repeated personal work with its own consent rules, and a Schedule is a time. Each would take rules that do not fit it.
- **No card for a watch of the Owner's own records.** The code still runs for weeks, and the Owner could not see what Billy understood.
- **A read that the Script builds at each check.** The Owner could not approve it, and outside text could steer it.
- **Web Search as a source.** A snippet is not a fact.
- **A level fire (each check where the condition is true).** The Owner would get the same message again and again.
- **Count caps for Triggers.** The Owner Cost Limit, the rate limits, and the Fire keys already bound the cost. An invented cap would refuse a watch for no reason.
- **A message about cost at the cost limit.** The Owner already has the notice of 0090.
- **A Trace for each check.** Polls each minute would fill the Trace store with records that say nothing.

## Known limits

- A frozen read cannot move its time window. The read of a version must stay right until its end date.
- A record wake checks only after a write. A condition about something that did not happen, or a window that moves with time, is seen at the next write.
- Many new matches in one check give many messages, one for each Fire key.
- A condition that is already true at the setup does not fire until it was false once. Only the card shows it.
- When the source rule asks for the dry run read, the Owner taps two cards.
- Cloudflare counts a unique worker for each id and code each day. A change on the same day starts a second one that the one Usage row does not count. The local day of the row is not always the day of Cloudflare.
- A warm isolate can keep module state of its own Trigger between checks.
- A stored Script that loops blocks the Personal Agent for `cpuMs` plus about 2 s, until the `cpu_limit` failure pauses it.
- The capabilities of the Notion server were not read.
- The Usage of checks can pass the Owner Cost Limit, because checks go on.

## Verification

Each ticket adds the checks of its part and runs `pnpm verify`. [The agent guide](../verification/agent.md#triggers) lists them. The highest risk is a false fire, or outside text that makes a change.

## Rollback

No code depends on this record yet. A rollback before the first code replaces this record with a new one. A later rollback must stop each Trigger and tell its Owner. It also needs a migration, and a Forget path for each store that stays.

## Revisit if

- A source that Billy uses offers push (MCP `subscriptions/listen`, or a provider watch API).
- The measured cost of a Trigger is far from the estimate, or Cloudflare changes the price of Dynamic Workers.
- Many Triggers read the same source. Then one shared read can serve them.
- Owners want a fire to act with no tap (#565, phase 4).
