# 0115: The main Conversation loads most tools on demand, each rule has one place, and Compaction counts only the stored history

Status: accepted

Date: 2026-12-15

Issue [#980](https://github.com/kacperborowieckb/billy/issues/980), spec [#978](https://github.com/kacperborowieckb/billy/issues/978). Terms follow [CONTEXT.md](../../CONTEXT.md).

Built: [#979](https://github.com/kacperborowieckb/billy/issues/979) (the count of Compaction and the cache breakpoint), [#981](https://github.com/kacperborowieckb/billy/issues/981) (the abilities list), and [#982](https://github.com/kacperborowieckb/billy/issues/982) (`load_tools`). Of section 4, one place for each rule, [#983](https://github.com/kacperborowieckb/billy/issues/983) built the rule for honest results and the rules of connected services, the web, and Scripts. [#984](https://github.com/kacperborowieckb/billy/issues/984) built the other rules, and [#985](https://github.com/kacperborowieckb/billy/issues/985) built the tool `settings` in place of five tools, with their rules. The current rules are in [Conversation and Turns](../areas/conversation-and-turns.md).

It changes these records:

- [0034](archive/0034-architecture-review-changes.md), "Compaction reads the token count of the provider": replaced. The count goes back to the rule of [0033](archive/0033-prompt-and-conversation-architecture.md), the token count of the stored history.
- [0082](0082-model-route-format.md), the `anthropic` format: each request gets a second cache breakpoint, at the end of the system text, and a route can say with `toolReferences: false` that it has no support for references.

The rule of 0033 that each Turn kind has a fixed tool set with fixed bytes stays.

## Facts that the decision uses

- **The fixed part passed the limit.** The smallest first-step request of a chat Turn grew from 9,697 input tokens (2026-11-26) to 48,745 (2026-12-14). `compactionHistoryTokenLimit` is 30,000. On 2026-12-14 there were 9 Compactions for 11 chat Turns, and Billy could not quote a message of the same day.
- **Most tools are rarely used.** A chat request carries 45 full tool definitions, about 30,000 tokens by estimate. In 593 chat Turns with a Trace (2026-11-15 to 2026-12-14), 38% called no tool. `run_script`, `triggers`, and `stored_scripts` hold a third of the tool text and were used in 8, 4, and 0 Turns.
- **The advice of the provider.** Anthropic recommends [tool search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool) from 10 tools or 10,000 tokens of definitions, and says that tool choice gets worse above 30 to 50 tools. A custom tool can return `tool_reference` blocks. A deferred definition is not in the cached prefix, and it cannot hold a cache breakpoint.
- **A Compaction loses the cache.** In the 7 days before 2026-12-14, the first model call after a Compaction read 0 cached tokens in 28 of 28 cases, because the only breakpoint is at the end of the request.
- **Proof of 2026-12-15.** 7 calls for each model went through the production AI Gateway with the route format of [0082](0082-model-route-format.md): all HTTP 200, about 0.05 USD in total. The request had 2 loaded and 3 deferred test tools and a breakpoint at the end of the system text.

  | Call | Claude Haiku 5.5: cache read / write | Claude Sonnet 5.5: cache read / write |
  | --- | --- | --- |
  | 1. The model calls `load_tools` | 0 / 3,622 | 0 / 3,622 |
  | 2. After the reference, the model calls the loaded tool | 3,622 / 875 | 3,622 / 838 |
  | 3. Text | 4,497 / 109 | 4,460 / 109 |
  | 4. Next Turn: the model calls the same tool with no new load | 3,622 / 990 | 4,569 / 44 |
  | 5. Text | 4,612 / 149 | 4,613 / 111 |
  | 6. New conversation | 3,530 / 77 | 3,530 / 77 |
  | 7. New conversation, the same tools not deferred | 0 / 5,724 | 0 / 5,724 |

  A load keeps the cached prefix (call 2). A loaded tool stays available in the next Turn (call 4). On Haiku, call 4 reads only the prefix of call 1 from the cache. The likely reason is not the deferral: Billy removes the thinking of earlier Turns from the history, and only Haiku returned thinking in that Turn. The breakpoint at the end of the system text gives a cache hit with no shared history (call 6). The gateway passes the deferral, because the same request with no deferral is 2,117 tokens larger (calls 6 and 7).

- **Limits of the proof.** It used small test tools and told the model to load first. It does not show that the model picks the right tool of Billy. The Evals of #981 and #982 must show that.

## Decision

### 1. Core tools and Deferred tools

- **Scope.** Only the main Conversation. The tool sets of Side Sessions and Job Turns do not change.
- **Core tools (13):** `capture_note`, `search_notes`, `close_open_loop`, `list_open_loops`, `set_schedule`, `list_schedules`, `search_web`, `find_mcp_tools`, `call_mcp_tool`, `make_proposal`, `react`, `stay_silent`, and `learn_style`. `load_tools` is also always loaded. It is not a Core tool: it exists only to load the others, and it has no line in the abilities list.
- **Change on 2026-12-23 ([#1086](https://github.com/kacperborowieckb/billy/issues/1086)): `start_background_job` is the 14th Core tool.** In a chat in which Billy had answered a like request from the web, the model did not load this tool. It called `search_web`, which it always sees. This is the "Revisit if" case of a needed tool that the model does not load. The rule for when to call it is in the system text and in the description, an exception to section 4: with the rule only in the system text, not every run started the job. The counts are in the [verification guide](../verification/agent.md#the-start-of-a-look-up-in-a-long-chat).
- **Change on 2026-12-29 ([0177](0177-one-tool-for-each-object-with-operations.md)): 10 Core tools.** `notes` takes the place of `capture_note`, `search_notes`, `close_open_loop`, and `list_open_loops`. `schedules` takes the place of `set_schedule` and `list_schedules`.
- **Deferred tools:** all others. The choice is one typed property of the tool declaration. A tool with no explicit choice is a Deferred tool, so a new tool does not make the prompt larger by accident.
- **Fixed bytes.** Each request holds the definition of each Deferred tool, with the same bytes. A load adds, removes, and changes no definition.
- **Size.** The definitions that are always loaded stay under 10,000 tokens by estimate. A test fails above it.
- **Routes.** Only a route that supports references defers. Each other route gets every definition in full and no `load_tools`. The support is a property of the route in `MODEL_ROUTES`: an `anthropic` route has it unless it says `toolReferences: false`, and an `openai` route never has it.

### 2. The abilities list

- The system text has one list of abilities, and code writes it from the tool declarations. It has one group for each ability, with one line for each tool: the name and a short hint.
- The list tells the model to load a tool before it says that it cannot do something. A run with no `load_tools` has no such text.
- Tools of connected services are not in the list. Their number has no limit, so they stay behind `find_mcp_tools`.

### 3. `load_tools`

- **Input.** Names of tools or groups. A group name loads each tool of the group.
- **Fallback.** A word that is not such a name is compared as a keyword with the names, groups, hints, and descriptions, and the best matches load. With no match, the result gives the group names. There is no second search tool.
- **Result.** Code makes the references, and the provider expands them. No search text leaves for a service. Code stores the result as data: the name of each loaded tool and how it was found, the names of the Core tools that it found, and the number of words with no match. It never holds the words of the model, because in an `untrusted` Turn they can come from outside text. The Model Gateway makes the references from that data when it sends a request, and only for tools that the request defers, because the provider refuses a request with a reference to a tool that it does not have. A result with no reference left goes as the data.
- **No new authority.** Its call class is `Read`. A load changes only what the model sees. The gate, the call classes, the Trust Level, the Receipts, and the limits see each call as before.
- **A call with no load** is handled as any call: code decodes the input and the gate decides.
- **Intents and actions.** A Script Intent and an action of `make_proposal` can name each tool that they can name today.
- **History.** A loaded definition stays available while its reference is in the history. The stored form keeps the result as it is, also for an `untrusted` Turn, because it holds only names that code wrote. A Compaction removes the Turn of the load, and a Forget that covers the Turn removes its content. A Stub replaces a load in two cases only. A load that failed is a Stub, and it had no reference. A done load is a Stub above `maxStoredToolResultCharacters` (4,000), and one load of all Deferred tools stays below that; a test holds this. In each case the model loads the tool again.
- **Restart and reset.** The result is in Turn progress, so a resumed Turn replays it.
- **Steps.** A load uses one model step of `maxToolSteps`. The limit does not change.
- **Traces.** The stored tool definitions say which tools were deferred. The Trace skeleton shows each load with the tool names, and if it was by name, by group, by keyword, or with no match.

### 4. One place for each rule

| Place | What it holds |
| --- | --- |
| System text | Who Billy is, trust and Untrusted Content, honest results, what cards and Receipts mean, and rules that join several tools |
| Abilities list (in the system text) | What exists and **when** to think of it |
| Tool description | **How** to use that tool, also for a Core tool |
| Tool result | What the model must do or say **next** in this case |
| Code | Each rule that code can enforce. The model gets only the result |

- One rule covers honest results: say that something is done only when a tool result of this Turn says so.
- The text says what the model sees: the call ran, waits for a tap, or was refused. It does not explain how code decides.
- Each rule that protects from Untrusted Content stays in the system text. The rule that a wish to delete something for good is a Forget stays in the abilities list.
- A test holds the size of the system text and fails when it grows.

### 5. Cache breakpoints

- A request of the `anthropic` format has an explicit breakpoint at the end of the system text. The provider puts the tool definitions before the system text, so this prefix holds both.
- The automatic breakpoint at the end of the request stays. Both have a lifetime of 1 hour.
- The `openai` format does not change.

### 6. The count of Compaction

- Code counts the stored history: each row of the Conversation that is not compacted, except the Summary. The system text, the tool definitions, the Owner Context Block, and the Summary never count.
- The count is the estimate of the Summary check and the Night Review: 1 token for each 3 UTF-8 bytes. One function gives it, for the trigger and for the cut.
- The newest whole Turns with at most `compactionKeptTokens` (8,000) stay word for word. The newest delivered Turn always stays, also when it is larger. Turns and Write-backs from before the last Summary can stay too.
- The limit stays 30,000 and the kept part stays 8,000.

## Why

- **The memory must not depend on the number of abilities.** The count of the provider covers the whole request, so each new tool made the chat memory shorter. An error of an estimate moves a Compaction a little, and it cannot grow with the prompt.
- **A list before a search.** The model sees what exists, and the catalog of about 30 tools is small. A keyword search over English text can miss a request in another language.
- **More Core tools than the advice.** Anthropic advises 3 to 5. With 13, the daily Turns need no load step. `learn_style` is small, and the model must see it to notice a correction of its style.
- **References keep the cache.** A definition that enters and leaves the tool set changes the first bytes of the request, and each change is a full cache miss.
- **Two places for one rule drift apart.** Twelve rules said "only after the tool succeeded", and Billy still claimed a change that no tool made.

## Rejected options

- **Keep the provider count and subtract the fixed part.** The provider gives one number for the whole request. The fixed part would be an estimate too, with more ways to be wrong.
- **Only raise the Compaction limit.** The next tools pass the new limit again.
- **The tool search of the provider (regex or BM25).** The model does not see what exists, and the search works on English text. The fake model cannot run it, so local tests could not prove a load.
- **Add and remove definitions during a Turn.** It changes the prefix.
- **One general tool that takes a tool name and a JSON input.** The model writes the input with no schema, and the gate loses the typed call.
- **Split Billy into several agents.** Out of scope of #978: each agent needs its own context, and the chat has one memory.
- **Remove rarely used tools.** No ability goes away.

## Revisit if

- The Evals of #982 show that the model does not load a tool that it needs, or that it offers fewer Proposals. Then the merge of that part stops.
- 7 days of production data show a Deferred tool that loads often, or a Core tool that is rarely used. Then move it.
- 7 days of production data show more than one Compaction for each 10 chat Turns. Then discuss other values for the limit.
- A model route that Billy needs has no support for references.

## Rollback

Treat the route as one with no support for references: each definition is then in the request in full, and there is no `load_tools`. To do this for an `anthropic` route, set `toolReferences: false` on the route in `MODEL_ROUTES`. The old loads in the history then go as the stored data, in text, with no reference. No stored row changes, so the way back is the same setting.
