# 0172: A removed tool input is an empty input with a Stub in the result

Status: accepted

Date: 2026-12-29

Issue [#1330](https://github.com/kacperborowieckb/billy/issues/1330). It changes how the request shows the stored input of [0078](archive/0078-stored-form-of-an-exposed-turn.md). What code removes and what it keeps does not change. The current rules are in [Approvals and trust](../areas/approvals-and-trust.md#input). Terms follow [CONTEXT.md](../../CONTEXT.md).

The stored history held `{"removed": "[Input removed from the history]"}` in the place of an input. On 2026-12-29 the real model copied this object three times as the input of a new call. Each call failed the schema check and cost one more model step. Records 0038 and 0078 name this case under "Revisit if". The system prompt already said that a Stub is not a call.

## Decision

1. **The request shows an empty input, `{}`,** for each call whose stored input has the mark `removed` of code. The tool name, the call id, and the pair stay.
2. **The result of the call holds a Stub.** One line in square brackets says that code removed the input, and gives the values that code kept. A text result gets the Stub as a last line. A JSON object gets it as the field `inputStub`. The Stub writes a list with round brackets, so the Stub stays one bracket group and the check for a reply with only Stubs finds a copy of it.
3. **Code makes this form when it builds the request, not when it stores the Turn.** Old and new rows have the same stored form, so there is no migration. The form of a row depends only on its Turn, so the bytes are the same in each later request.
4. **An input with no removed value stays as it is.**

## Reasons

- The model copies what stands in the place of an input. An empty input has no text to copy, and the text is now in the place where a model expects data.
- An empty input fails the check of each tool that needs a value. For a tool that takes no input, it is the correct input. `start_background_job` is such a tool, and the placeholder broke its call.
- The mark in the stored row says which inputs code changed. A row with no mark cannot say it.

## Rejected options

- **Leave out only the mark, and keep the kept values in the input.** This is the smallest change. But a part of an old input can pass the check: `call_mcp_tool` with a Connection and a tool runs with no arguments, and `settings` with an op and an action makes a change. The model already copied lists with half items for this reason (see "Input" in the area doc). A wrong call that runs is worse than a call that fails.
- **A stand-in tool name for the old call.** A copy of it can never run. But the history then holds calls of a tool that does not exist, the model does not see which tools it used, and a loaded definition loses its reference.
- **The whole pair as a text of code.** The history then shows changes with no tool call before them. In [#243](https://github.com/kacperborowieckb/billy/issues/243) the model learned from such text to write a line in place of a call (0038).
- **Text in each removed field.** Such an input passes the check, so a copy of it runs.
- **Only a stronger sentence in the system prompt.** It was there and did not help.
- **A new stored form with a migration.** It gives the same request with more risk.

## Known limits

- A Compaction reads the stored rows as data, with the placeholder. That call has no tools, so the model cannot copy the placeholder as a call.
- The tests use a scripted model. They show the request, not that the real model stops the copies.
- An empty input passes the check of tools whose fields are all optional: reads such as `find_files`, and also `cancel_schedule` and `stop_background_job`. The placeholder passed these checks too. `cancel_schedule` then refuses. `stop_background_job` stops a job only when it is the only one that runs, or the one whose card the Owner answered.
- The result of `load_tools` reaches a Claude route as references to the loaded definitions, with no Stub.
- The first request after the deploy misses the prefix cache, because the system text changed.

## Revisit if

- The model sends empty inputs for tools that need a value.
- The model writes the Stub in a reply or in a call.

## Rollback

Revert the change. The stored rows are the same before and after it.
