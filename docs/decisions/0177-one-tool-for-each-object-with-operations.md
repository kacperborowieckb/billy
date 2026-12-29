# 0177: One tool for each object, with Operations

Status: accepted

Date: 2026-12-29

Issue [#1351](https://github.com/kacperborowieckb/billy/issues/1351), of spec [#1350](https://github.com/kacperborowieckb/billy/issues/1350). The repository owner agreed on the spec. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Tools of a run](../areas/background-jobs.md#joined-tools).

It changes these records:

- [0115](0115-core-and-deferred-tools.md), the list of Core tools: `notes` takes the place of `capture_note`, `search_notes`, `close_open_loop`, and `list_open_loops`. The Operations of `update_note` and `list_linked_notes`, which were Deferred tools, are in it and are always loaded. `schedules` takes the place of `set_schedule` and `list_schedules` ([#1352](https://github.com/kacperborowieckb/billy/issues/1352)). The Operations of `change_schedule` and `cancel_schedule`, which were Deferred tools, are in it and are always loaded. There are 10 Core tools.
- [0094](0094-routines-trackers-and-coaching.md), section 7, [0118](0118-goal-plans-and-one-self-started-budget.md), and [0137](0137-planned-jobs.md): `routines` takes the place of `routines` and `change_routine`, and `goals` takes the place of `goal_plan` and `planned_jobs` ([#1354](https://github.com/kacperborowieckb/billy/issues/1354)).
- [0101](0101-one-call-class.md), "A tool declares it": in a joined tool, each Operation declares its own call class.

## Decision

1. **One tool for each object of the Owner.** A **joined tool** has a short text and its **Operations**. The input field `op` names the Operation. There are 11, in [the old names](#the-old-names). The other 31 tools that the model can see keep their names. This count leaves out the browser moves and the answer of the page look.
2. **An Operation is a whole tool declaration.** It has its own Tool facts, call class, Owner tap, deciding values, undo, and Receipt rules. The gate, the Receipts, and the Traces ask the Operation of the call and never the joined tool. So an Operation asks the Owner exactly when its old tool asked.
3. **Each run sees only the Operations that its facts permit.** The text, the input, and the line of the tool in the abilities list name no other one.
4. **One shared way.** `joinedTool` picks the Operation for each joined tool. A joined tool brings its text, its ability group, its Operations with their hints, and its line in `ops-of-tools.ts`. The shared way does not change.
5. **The input is flat, and code checks it.** The input has `op` and the fields of all Operations of the run. A field that the Operation does not take, or an Operation that the run does not have, changes nothing. The refusal names what is possible.
6. **A call of a gone tool is not translated.** It changes nothing, it does not break the Turn, and code tells the Owner that it does not work any more. This holds for a stored call that waits for a tap, for a button of a Proposal, and for an Intent of a Stored Script. The translation of the five setting tools from before `settings` stays.

## The old names

Earlier decision records keep the old names. This table gives the Operation that does the work now.

| Joined tool | Old tool: `op` |
| --- | --- |
| `notes` | `search_notes`: `search`. `list_open_loops`: `open_loops`. `list_linked_notes`: `linked`. `capture_note`: `add`. `update_note`: `change`. `close_open_loop`: `close_loop` |
| `schedules` | `list_schedules`: `list`. `set_schedule`: `set`. `change_schedule`: `change`. `cancel_schedule`: `cancel` |
| `files` | `find_files`: `find`. `read_file`: `read`. `read_file_pages`: `read_pages`. `save_job_file`: `save` |
| `background_jobs` | `list_background_jobs`: `list`. `message_background_job`: `message`. `stop_background_job`: `stop`. `show_current_screen`: `show_screen` |
| `work_log` | `work_log`: `list`, `correct`, `delete`. `read_work_log`: `read`. `log_work`: `add` |
| `routines` | `routines`: `list`, `describe`, `entries`, `query`, `cannot_compute`. `change_routine`: `set_up`, `log`, `correct`, `delete_entry`, `confirm`, `change`, `pause`, `hold`, `resume`, `coaching` |
| `goals` | `goal_plan`: `list`, `start`, `change`, `pause`, `continue`, `end`. `planned_jobs`: `list`, `plan_job`, `change_job`, `stop_job` |
| `changes` | `list_changes`: `list`. `undo_receipt_item`: `undo` |
| `grants` | `list_grants`: `list`. `ask_for_grant`: `ask` |
| `connections` | `connect_mcp_server`: `connect`. `disconnect_mcp_connection`: `disconnect` |
| `devices` | `connect_phone`: `connect`. `show_devices`: `show` |

## Reasons

- The model has fewer tools to choose from.
- Each object has one text to tune.
- A change needs one step less where its tool had to be loaded first.

## Rejected options

- **One tool for each action, as before.** There were 64 definitions, and most jobs load all of theirs.
- **One tool for all records of the Owner.** Its input is too wide, and the rules of the objects mix.
- **One approval for all Operations of a joined tool.** A read would ask the Owner, or a change would not.
- **Translate the calls of gone tools.** An open card lives for some days at most. The code of the translation would stay for much longer, for each joined tool.

## Known limits

- The input schema that the provider gets does not say which field belongs to which Operation. The text of the tool says it, and code checks it.
- An open card or button from before the update does not work. The Owner asks again.

## Review when

- The Evals after the last joined tool show that the model picks a wrong Operation or a wrong field more often than it picked a wrong tool.
- A provider supports a different input for each `op` with no loss of the cache.

## Rollback

Deploy the earlier code. No stored data changes its form. A card that waits with a call of `notes` then does not work.
