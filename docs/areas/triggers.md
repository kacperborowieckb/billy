# Triggers

The accepted design is [decision 0109](../decisions/0109-trigger.md), spec [#798](https://github.com/kacperborowieckb/billy/issues/798). Terms follow [CONTEXT.md](../../CONTEXT.md): Trigger, Trigger version, Wake, Trigger read, Fire key, and Trigger Turn.

This doc holds only the rules that are true in code. They come from a watch over records ([#802](https://github.com/kacperborowieckb/billy/issues/802)) and from the Owner controls and the end date ([#803](https://github.com/kacperborowieckb/billy/issues/803)). The code is in `apps/agent/src/trigger`. Each later ticket of #798 updates it.

## Setup

- **The tool.** `triggers` has the ops `set_up`, `list`, `pause`, `resume`, `change`, and `stop` ([Owner controls](#owner-controls)). It is in the tool set of the main Conversation, and `make_proposal` cannot offer it. `list`, `pause`, and `stop` are `Read`. `set_up`, `resume`, and `change` are `AlwaysAsk`, so no Grant and no Owner words skip the card.
- **Owner words.** Code refuses a setup when the Burst has no words that the Owner wrote, and in a Turn with no Burst. The stored goal is the text of the Owner's own messages of the Burst.
- **Input.** `label` (40 characters), `when` (120 characters, the end of "tell you when ..."), `sources` (`trackerIds`, `notes`, `fileExtracts`, at least one), `script`, and `endDay` (optional, a local `YYYY-MM-DD`).
- **Dry run.** Before the card, code runs the Script once on the real data on the `load()` path of the Script runner, with one `script_run` Usage row, and records the reads for Forget as for `run_script`. A Script that fails makes no card, and the model gets the failure. The failure message is left out when the data was `untrusted`.
- **Proposed.** The Trigger and its version are stored as `proposed`, with the matches of the dry run as its first Fire keys. A `proposed` Trigger is never checked. Code deletes one that is older than the Approval expiry at the next setup.
- **The card.** The question is `Watch "<label>": tell you when <when>?` with [Start], [Details], and [No]. Details say what Billy reads, that it checks on each change, the last day, what a fire does, and what the check finds now.
- **The tap.** [Start] makes the Trigger `active` with the Trust Level of the setup Turn and checks it once.
- **End date.** 30 days after the setup, or 23:59 local time of `endDay` when the Owner asked for another end. A day that is not real or is in the past makes no card.

## Owner controls

- **Owner words.** Code refuses `pause`, `resume`, `change`, and `stop` when the Burst has no words that the Owner wrote.
- **List.** `list` gives each watch with `watchId`, label, "when" line, last day, and state: `active`, `paused`, or `ended`. A stopped watch and a watch that waits for its first tap are not listed.
- **Pause and stop** run at once with no card. A paused watch runs no check and keeps its Fire keys. A stopped watch runs no check, sends no held message, and cannot start again. A second pause or stop changes nothing.
- **Resume.** The card asks the setup question with [Resume], [Details], and [No]. It has no dry run, because the read, the Script, and the Fire keys do not change. After the tap, code checks, so a thing that appeared during the pause fires. A resume of an ended watch watches 30 days from the tap.
- **Change.** The call gives only what changes. It makes a new Trigger version with a dry run, and the card says what changes (name, "when" line, what Billy reads, last day, and that the check is new), with [Change], [Details], and [No]. The old version runs until the tap. The new version keeps the end date unless the call gives `endDay`; for an ended watch it is 30 days. The stored goal is the old goal and the words of the change. The Fire keys of the old version stay, and the matches of the dry run are added, so a thing that was told is not told again. The Trust Level never goes back to `owner`.
- **A stale card.** A tap on a `change` or `resume` card changes nothing when the watch got a new version or was stopped after the card.
- **Stop button.** Each fire message has [Stop], also the plain line. The tap stops the watch with no model call. A second press says that it is already stopped.

## End

- At the end date, an `active` or `paused` watch becomes `ended`, and code runs no check.
- Code sends one line, `I stopped watching "<label>" after <days> days.`, with [Keep watching], to the Primary Channel, with a Write-back and no model call. Only Quiet Hours hold it. The line waits in `trigger_notices`; a send that fails is tried again after 5 minutes.
- [Keep watching] sets the end date to 30 days from the tap with no other change and checks again.
- A stop, a resume, or a change before the line was sent drops the line.

## Check

- **Record wake.** Database triggers on `notes`, `files`, and `tracker_entries` count a write for each `active` Trigger that watches that record. A migration that rebuilds one of these tables must create the triggers again.
- **When.** Code checks at the end of each Turn that the Personal Agent takes and on its alarm, which is due at once while a check waits. One check runs at a time.
- **No model.** The stored Script runs on the Script runner by the stable id `trigger:<Trigger id>:<hash of the Script, limits, and compatibility date>` over a Snapshot of the declared sources.
- **Result.** `{ values: [{ key, values }] }`: the matches, each with a Fire key (200 characters) and flat values. `noData` counts as no match. Intents are an `invalid_outcome`.
- **Usage.** One `trigger_check` Usage row for each Trigger and local day, at `scriptRunCostUsd`. A reached Owner Cost Limit does not stop checks.
- **Failure.** A failed check never fires and changes no stored Fire key. It is retried at the next wake. Plain failure lines and a pause are not built ([#805](https://github.com/kacperborowieckb/billy/issues/805)).

## Fire

- **Edge fire.** A match fires when its Fire key was not in the matches of the last successful check. Code stores the keys of that check.
- **One Event.** In one transaction, code stores the keys, one `trigger_fires` row for each new key, and one `TriggerFired` Inbox Event for each, keyed by the Trigger id, the version, the key, and the number of the check.
- **Trigger Turn.** A Side Session run with the Model Task `trigger`. The input is the stored goal. The Run block has the label and the values of the match, marked as Untrusted Content when the fire is `untrusted`. The tool set is that of a Scheduled Task Turn. It writes a Write-back with the kind `Trigger`.
- **Trust.** A fire is `untrusted` when the check read an `untrusted` row or the Trigger is `untrusted`. An `untrusted` File extract makes it a run that got `untrusted` File text.
- **Delivery.** One message in the Primary Channel. Only Quiet Hours hold it. The send Budget, the cost Budget, Mutes, and Merge do not apply, and it records no Outcome. The message has [Stop]. A fire of a stopped watch sends nothing. A held fire of an earlier version uses the label and the goal of that version.
- **Plain line.** At a reached Owner Cost Limit, and when the Trigger Turn fails, code sends `Heads up: you asked to hear when <when>, and it happened ("<label>").` At a reached limit there is no model call.

## Trace

- A check that fires or fails writes a Trace with the task `trigger_check` (`trigger_check_fired` or `trigger_check_failed`): the Trigger id, version, Script, row ids, input hash, new matches, and failure kind. A check that does not fire writes no Trace.
- A Trigger Turn writes a Trace with the task `trigger`.

## Storage and Forget

- Tables `triggers`, `trigger_versions`, `trigger_fire_keys`, `trigger_fires`, and `trigger_notices`, each in the storage manifest with the treatment `delete`. A stopped Trigger keeps its rows until a Forget.
- Code deletes a version that waits for a tap longer than the Approval expiry at the next setup or change.
- `forgetTrigger` and `forgetEveryTrigger` (`trigger-forget.ts`) delete all rows of one Trigger or of each Trigger of the Owner. No path of the Owner calls them yet ([#806](https://github.com/kacperborowieckb/billy/issues/806)). A pending `TriggerFired` Event of a deleted fire sends nothing.
- Stop of a Trigger by a Forget of a watched record, redaction, open Proposals, and export are not built ([#806](https://github.com/kacperborowieckb/billy/issues/806)).
