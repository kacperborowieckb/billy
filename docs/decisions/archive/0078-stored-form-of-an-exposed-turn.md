# 0078: An exposed Turn keeps its Bounded values and its results that hold no Untrusted Content

Status: superseded by the [Approvals and trust area doc](../../areas/approvals-and-trust.md)

Date: 2026-12-01

Issue [#462](https://github.com/kacperborowieckb/billy/issues/462), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). The repository owner agreed the rule in the design of #451. It changes [0038](0038-conversation-tool-history.md) and reuses the Bounded value rule of [0073](0073-bounded-read.md).

The main Conversation is exposed to outside text for good (0038, "What follows from the mark"), so the `untrusted` stored form is the normal one. In it, each tool call kept a removed input and a Stub as its result, also a call that read only data of the Owner. Billy then forgot what it had read and asked again.

It supersedes these rules. All other rules of the named records stay in force.

- [0038](0038-conversation-tool-history.md), "Tool history", "Input": code replaces each tool-call input with one fixed value. Code now keeps the Bounded values of the input and removes each text value.
- [0038](0038-conversation-tool-history.md), "Tool history", "Result": the result is a Stub. A result that holds no Untrusted Content, is not large, and is a successful result is now kept in full.
- [0038](0038-conversation-tool-history.md), "What follows from the mark": "Each later tool call is stored with a removed input and a Stub as its result, also a call that read only data of the Owner."
- [0038](0038-conversation-tool-history.md), "Rejected options", "Keep the connection and the tool in the stored input": for `call_mcp_tool`, the stored input now keeps the Connection and the tool when the MCP Catalog lists them. The input says that text values were removed, so it does not look like a call with no arguments.

## Decision

### Input

- For each tool call of an `untrusted` stored form, code keeps the Bounded values of the input and removes each text value. The Bounded values are: an `enum` or `const` value, a boolean, a number or an integer, a string with the `format` `date`, `date-time`, or `time` that code checks (0073), and a string with the `format` `uuid` that fits the UUID pattern. Other fields of an input object, and items of an array, follow the same rule. For an `anyOf` or `oneOf`, code keeps the branch that keeps the whole value, else the branch that keeps the most Bounded fields, so the tag of a tagged union stays when its text is removed. A string with the fixed local due time pattern (`YYYY-MM-DDTHH:mm`, `localDueTimePattern`) is also a Bounded value, because only digits fit it. A `$ref` is followed inside the schema. Any other declaration removes the value: a plain string, another format, an object with no declared properties, a field that the schema does not declare.
- Code derives which field is bounded from the JSON input schema of the tool. There is no list of fields by hand. A tool can give its own rule: `call_mcp_tool` does.
- When code removed a value, the stored input holds the kept values and the field `removed` with the fixed text `[Text values removed from the history]`. When code removed nothing, the stored input is the sent input. When the input is not an object, or the tool is not known, the stored input is the fixed value of 0038.
- **`call_mcp_tool`.** The stored input keeps `connection` when the MCP Catalog has it and `tool` when the Catalog lists it. It keeps an argument of a tool with a pin when the argument is a Bounded value by the rule of 0073, including an id that code read from a result of the same Connection. Each other argument is removed. A tool with no pin keeps no argument. The rule for one argument and the rule for a whole call are the same function.
- **When code derives it.** The Model Turn derives the stored inputs from the tools of the Turn, in the transaction that keeps the finished steps, and keeps them in Turn progress (table `turn_stored_inputs`). A saved input is never replaced: a later keep, for example after a reset at the step limit, adds only the calls that have no saved input. The commit reads them, so a Turn that recovery stores after a reset gets the same inputs as the normal path. A call whose tool is not in the set of the Turn stores the fixed value of 0038. Every path that keeps the finished steps of a Turn also keeps the stored inputs in the same transaction (the finished run, a failed model call, and the step limit). A Turn that a reset stops before that point is not committed: recovery runs the model again, so the commit always finds the rows. If a row is ever missing, the stored input is the fixed value of 0038, which is the safe form.

### Result

- A result is kept in full when it is a `json` or `text` result, its status is done (also for an MCP call, by the status in its output), it holds no Untrusted Content marker, and it is not above `maxStoredToolResultCharacters`.
- Each other result is a Stub as before: a result with Untrusted Content, a large result, a failed call, a call with no result, and a call that waits for Approval or for an answer of the Owner. A failure text and the text of an Approval can repeat words that the model wrote from outside text, so they stay Stubs.
- The rule leans on the marker (0029, 0033). A tool whose result holds text from outside must mark it, as `call_mcp_tool`, `search_web`, and the Note tools do.

### What does not change

- No step text is kept, the call id is the hash of the Turn Event id and the call id, and the reply is kept (0038).
- The Stub text and the system text still tell the model to read data again by itself and never to repeat a change.
- Rows from before do not change, and no migration rewrites them. The migration of this record adds the table `turn_stored_inputs` only.
- A Turn whose stored form equals the bytes that it sent is no planned miss. The call id is still the hash, so a Turn with a tool call always differs from what it sent, and the planned miss reason `stub_in_turn_before` stays for it. A Turn with no tool call and no marker is equal and is no planned miss.

## Why

The mark says where outside text can be. A value of a fixed type carries little data (FIDES, cited by #451), so the part of a call that cannot hold text is safe to keep. A result that holds no marker holds no outside text. So the model can see what it did and read, and it does not ask the Owner or read the same data again.

## Known limits

- A model that obeys injected text can still choose a Bounded value, for example an id or a number, and it stays in the history. A Bounded value carries some bits, as in 0073.
- A result is safe only when its tool marks outside text. A tool that returns outside text with no marker would now enter the history in full. The tests check the tools that return outside text today. `list_schedules` marks the prompt of a Schedule with the Prompt Origin `model_text`, because a later run reads that prompt as an instruction and it can hold text from outside (found in review of this change).
- The prefix cache effect is not measured. It needs a measurement on a deployed Instance, as the earlier prefix measurements did. The stored form is longer than the Stub form, so the history grows faster and Compaction runs sooner. The planned miss reason stays, so `pnpm control doctor` still counts a Turn with a tool call as a planned miss.
- `mute_proactive_message` returns the Open Loop kinds in its result with no marker. A kind is a label of at most 40 characters (`maxOpenLoopKindLength`) that a model wrote, so it can come from outside text. The stored form now keeps it in full. Marking it would make each mute call raise the Trust Level of the Turn, and an undo of a kind mute would then ask for a tap. A review of this change named the gap, and the work to close it (a way for a tool to keep its result a Stub with no marker) is tracked in [#490](https://github.com/kacperborowieckb/billy/issues/490). The repository owner accepted this limit on 2026-12-01.
- A code revert does not restore the Stub form of rows that are already stored. Rows keep their inputs and results until Compaction replaces them, so a revert needs the table and the rows to be handled together (the repository owner has no production Instance yet, #190).
- A tool schema with `allOf`, `not`, `if`, or an unresolved `$ref` keeps no value, so such a tool is stored with the fixed value.
- The tests use a scripted model. No real model ran with the new stored form.

## Rejected options

- **A list of bounded fields by hand for each tool.** The list drifts from the schema.
- **Keep the whole input of a call that holds no marker.** A model writes the input after it read outside text, so a marker in the Turn does not say that the text of the input is clean.
- **Keep a failed result or the text of an Approval.** They can echo the input of the call.
- **Derive the stored inputs again in the commit from the Trace.** A Turn that stops before its Trace, and the step limit path, would store another form.

## Revisit if

- The model copies the removed field `removed` into a call.
- The history grows so fast that Compaction runs much more often than before.
- The measurement on a deployed Instance shows a prefix cache loss that the new form causes.
