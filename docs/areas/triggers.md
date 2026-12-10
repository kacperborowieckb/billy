# Triggers

The accepted design is [decision 0109](../decisions/0109-trigger.md), spec [#798](https://github.com/kacperborowieckb/billy/issues/798). Terms follow [CONTEXT.md](../../CONTEXT.md): Trigger, Trigger version, Wake, Trigger read, Fire key, and Trigger Turn.

This doc holds only the rules that are true in code. They come from the first slice, a watch over records ([#802](https://github.com/kacperborowieckb/billy/issues/802)). The code is in `apps/agent/src/trigger`. Each later ticket of #798 updates it.

## Setup

- **The tool.** `triggers` has the ops `set_up` and `list`. It is in the tool set of the main Conversation, and `make_proposal` cannot offer it. `list` is `Read`. `set_up` is `AlwaysAsk`, so no Grant and no Owner words skip the card.
- **Owner words.** Code refuses a setup when the Burst has no words that the Owner wrote, and in a Turn with no Burst. The stored goal is the text of the Owner's own messages of the Burst.
- **Input.** `label` (40 characters), `when` (120 characters, the end of "tell you when ..."), `sources` (`trackerIds`, `notes`, `fileExtracts`, at least one), and `script`.
- **Dry run.** Before the card, code runs the Script once on the real data on the `load()` path of the Script runner, with one `script_run` Usage row, and records the reads for Forget as for `run_script`. A Script that fails makes no card, and the model gets the failure. The failure message is left out when the data was `untrusted`.
- **Proposed.** The Trigger and its version are stored as `proposed`, with the matches of the dry run as its first Fire keys. A `proposed` Trigger is never checked. Code deletes one that is older than the Approval expiry at the next setup.
- **The card.** The question is `Watch "<label>": tell you when <when>?` with [Start], [Details], and [No]. Details say what Billy reads, that it checks on each change, the last day, what a fire does, and what the check finds now.
- **The tap.** [Start] makes the Trigger `active` with the Trust Level of the setup Turn and checks it once.
- **End date.** 30 days after the setup. After it, code runs no check. `list` shows `ended`.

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
- **Delivery.** One message in the Primary Channel. Only Quiet Hours hold it. The send Budget, the cost Budget, Mutes, and Merge do not apply, and it records no Outcome. The Stop button of a fire message is not built ([#803](https://github.com/kacperborowieckb/billy/issues/803)).
- **Plain line.** At a reached Owner Cost Limit, and when the Trigger Turn fails, code sends `Heads up: you asked to hear when <when>, and it happened ("<label>").` At a reached limit there is no model call.

## Trace

- A check that fires or fails writes a Trace with the task `trigger_check` (`trigger_check_fired` or `trigger_check_failed`): the Trigger id, version, Script, row ids, input hash, new matches, and failure kind. A check that does not fire writes no Trace.
- A Trigger Turn writes a Trace with the task `trigger`.

## Storage and Forget

- Tables `triggers`, `trigger_versions`, `trigger_fire_keys`, and `trigger_fires`, each in the storage manifest with the treatment `delete`.
- `forgetTrigger` and `forgetEveryTrigger` (`trigger-forget.ts`) delete all rows of one Trigger or of each Trigger of the Owner. No path of the Owner calls them yet ([#806](https://github.com/kacperborowieckb/billy/issues/806)). A pending `TriggerFired` Event of a deleted fire sends nothing.
- Stop of a Trigger by a Forget of a watched record, redaction, open Proposals, and export are not built ([#806](https://github.com/kacperborowieckb/billy/issues/806)).
