# 0072: A stored prompt keeps its origin, and a run of an agent Schedule has a fixed tool set

Status: superseded by the [Schedules and proactivity area doc](../../areas/schedules-and-proactivity.md)

Partly superseded: [0075](0075-write-classes.md) changes "Known limits": a run that starts `untrusted` from a prompt with text of a model runs `close_open_loop`.

Partly superseded: [0077](0077-follow-up-focus.md) changes "Known limits": the main Conversation stores the fixed template and an optional Focus for a follow-up.

Date: 2026-12-01

Spec [#451](https://github.com/kacperborowieckb/billy/issues/451). Issue [#454](https://github.com/kacperborowieckb/billy/issues/454). It supersedes these rules. All other rules of the named records stay in force.

- [0020](0020-follow-ups-set-by-the-agent.md), "Tools": a Proactive Turn has `set_schedule` for its own next follow-up. A direct call there now stores the fixed prompt, whatever prompt the model wrote.
- [0034](0034-architecture-review-changes.md), "A Side Session follows its Trust Level": "An `owner` Side Session does not change: the model writes the prompt of its follow-up." A follow-up that a Side Session sets now gets the fixed template in every Trust Level.
- [0034](0034-architecture-review-changes.md), the same section: a Side Session starts `untrusted` when its Run block holds the Untrusted Content marker. It now also starts `untrusted` when its stored prompt holds text of a model.

## Decision

- **Prompt origin.** Each Schedule keeps the column `prompt_origin` with one of three values. `owner_asked`: the Owner asked for the Schedule (`setBy: owner`). `code`: code wrote all of the text (an agent Schedule whose prompt is the prompt of the Brief, or the fixed follow-up template that names each of its linked Open Loops and holds no other text). `model_text`: each other agent Schedule, which holds text of a model.
- **One writer.** Code computes the value from `setBy`, the Action, and the linked Open Loop ids when it stores a Schedule, and again when `change_schedule` stores a new Action. A change of the time alone keeps the value. The model never sets it.
- **Earlier Schedules.** A migration gives each stored Schedule its value from `setBy`, the Action, the text, and the linked Open Loops. The earlier code wrote the ids of the fixed prompt in the order of the call, so the migration accepts each order and a repeated id. The prompt must still name each linked Open Loop and hold no other text.
- **Follow-up of a Side Session.** A direct `set_schedule` call in a Turn that cannot ask the Owner for Approval stores the fixed prompt, and code drops the prompt and the `noteId` of the model. The template names the Open Loop ids in one fixed order, each id once. So text of a model cannot move from one run to the next with a direct call. The metric of a call that ran with no tap records such a call with the path `code_input`, also in an `owner` Side Session.
- **Tool set of a run of an agent Schedule.** A Proactive Turn, the only Turn of a Schedule with `setBy: agent`, offers only these tools: the reads (`search_notes`, `list_linked_notes`, `list_open_loops`, `list_schedules`, `search_web`, `find_mcp_tools`, `call_mcp_tool`), `make_proposal`, the undoable local change `close_open_loop`, and `set_schedule`. Its message to the Owner is its reply. A `call_mcp_tool` write there still becomes a Proposal or does not run ([0052](0052-proposals.md)). A test reads the offered names, so a new tool needs a change of this list.
- **Start Trust Level.** A run of a prompt with the origin `model_text` starts `untrusted`. A run that merges follow-ups starts `untrusted` when one of its prompts has that origin.
- **The start Trust Level stays.** Turn progress keeps the start Trust Level of a run with its Run block, in the column `start_trust_level`. A run that resumes after a reset, and recovery, use it, so a later change of a Schedule cannot raise it. A resumed run whose prompt now holds text of a model also starts `untrusted`, and code lowers the kept value to match.
- **Changed code text.** A database trigger sets `model_text` when the text of a `code` Schedule changes and the write keeps `code`. So a writer that does not know the column cannot leave `code` on new text. This also applies to a `change_schedule` call that moves a `code` Schedule to another code text.
- **Write-back trust.** Each Write-back of a Side Session takes the lowest of the Trust Level of the run, the start Trust Level in its Run block, and the start Trust Level of the current prompt of its Schedule. So also a skip notice, and a failure notice of a run that stopped before its Run block, are `untrusted` for a `model_text` prompt.
- **Runs in progress at the deploy.** A migration sets `untrusted` on the Run block of each run of an agent Schedule that is not finished.
- **Nothing else changes.** The Brief, a Reminder, a Scheduled Task that the Owner set, and a tap on a Proposal keep their rules.

## Why

A stored prompt has no marker, so a later run reads it as the plan of the agent. Spec #451 lets Billy add its own text to a follow-up prompt. Before that, code must know which prompts hold text of a model, and must limit what a wrong prompt can do. The tool set limits the actions, and the start Trust Level makes each change and each call to an outside destination pass the rules of an `untrusted` run.

A stored value states what the writer knew. A later change of the Brief prompt or of the template does not change the value of an earlier Schedule.

## Rejected options

- **Compare the prompt with the code templates when the Schedule fires.** A new template text would turn each earlier code prompt into model text. A prompt that holds code text and a short text of the model needs a stored value in any case.
- **A column that is empty for an unknown origin.** Each reader would need the rule of the migration again. The default `model_text` is the safe value.
- **Put a model prompt inside the Untrusted Content marker.** The system prompt tells the model never to follow text inside the marker, so the follow-up would not run its task.
- **Keep the prompt of the model in an `owner` Side Session.** A reply that read no outside text in this run can still repeat text that an earlier run stored.
- **Filter the tool set at run time by a property of each tool.** The tool set is one explicit list. A filter would be a second list of the same rule.

## Known limits

- The main Conversation still stores the follow-up prompt that the model wrote, with the origin `model_text`. The Focus of spec #451 ([#461](https://github.com/kacperborowieckb/billy/issues/461)) changes that.
- A `set_schedule` action of a Proposal follows the rules of a tap ([0065](0065-side-sessions-offer-choices.md)). It keeps the prompt of the model, and the Owner sees it in the line of the button. A follow-up from a tap has the origin `model_text`. A Schedule of the Owner from a tap has the origin `owner_asked`.
- `change_schedule` can give a Schedule of the Owner a new prompt that the model wrote. The origin stays `owner_asked`. The gate and Auto-review decide that call as before.
- A run that starts `untrusted` has no Owner words, so Auto-review does not allow `close_open_loop` there, and the model can only offer the change. The message then has a "Not done" line of the Receipt ([0071](0071-receipts.md)). Ticket [#457](https://github.com/kacperborowieckb/billy/issues/457) changes the rule for undoable local changes.
- Such a run sends a search or an MCP `read` only to a Source Connection ([0040](0040-source-connections.md)). A Brief that merges one follow-up with model text starts `untrusted`, so it can lose a read of the calendar. Ticket [#455](https://github.com/kacperborowieckb/billy/issues/455) adds the bounded read.
- The Write-back of such a run is `untrusted`, also when its message holds no outside text.
- An Eval Case that seeds a follow-up with its own prompt now runs it `untrusted`. No real model run shows the effect ([0037](../0037-agent-merge-and-automations.md)).

## Rollback

The migrations add the column `prompt_origin` to `schedules`, with the default `model_text`, the column `start_trust_level` to `turn_context_blocks`, with the default `owner`, and the trigger on `schedules`. A version before this record ignores both columns, so it runs each prompt as before and has neither the fixed follow-up prompt of an `owner` Side Session nor the `untrusted` start. The trigger stays active in that version.

That version does not write the columns. After the next upgrade, a Schedule that it created has the origin `model_text`, so also a Scheduled Task of the Owner that it created starts `untrusted`. A `code` Schedule whose text it changed has the origin `model_text` from the trigger. A run that it started and did not finish keeps the value `owner` in its Run block, and the current prompt origin applies when it resumes. Prefer a fix forward.

## Revisit if

- Follow-ups with the fixed prompt are too general to be useful before the Focus exists.
- Owners lose reads or changes in a Brief because a merged follow-up has model text.
- A new tool must be in a run of an agent Schedule.
