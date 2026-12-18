# 0124: A reply row or a Write-back is `untrusted` only for the outside text of its own run, and a Compaction writes an `owner` Summary

Status: accepted

Date: 2026-12-18

Issue [#1034](https://github.com/kacperborowieckb/billy/issues/1034), part B of spec [#1031](https://github.com/kacperborowieckb/billy/issues/1031). The repository owner approved the spec on 2026-12-18. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Conversation and Turns](../areas/conversation-and-turns.md#trust-level-of-rows) and [Approvals and trust](../areas/approvals-and-trust.md#trust-level-of-a-turn).

It supersedes these rules. All other rules of the named records stay in force.

- [0030](archive/0030-untrusted-context-of-a-turn.md), as [0038](archive/0038-conversation-tool-history.md) changed it: a reply of a Turn that starts `untrusted` from the stored Conversation is stored `untrusted`, so the next Turn starts `untrusted` from it. Carried state no longer continues the chain.
- The rule of the Conversation and Turns area doc that the reply row takes the Trust Level of the stored Conversation at storage time.
- The Summary rule of the Conversation and Turns area doc ([#1036](https://github.com/kacperborowieckb/billy/issues/1036)): a Summary is `untrusted` when its Compaction read an `untrusted` row, and it keeps the Source Connections of all rows that its Compaction read.

It keeps the start rule of 0030: a Turn whose request sends an `untrusted` row starts `untrusted`.

## Decision

1. **Two facts for each Turn.** The Turn Trust Level stays the result of own outside text and carried state ([#1032](https://github.com/kacperborowieckb/billy/issues/1032)). Every rule that reads it does not change: the destination rule, the stored form with Stubs and hashed ids, and the Trust Level of a Pending Approval.
2. **The reply row takes the own trust.** The reply row of an Owner message Turn is `untrusted` only when its own run got outside text: an own start source, a marked tool result, or the marker in its inputs or steps. An `untrusted` row or Summary in the request, an open `untrusted` Pending Approval, and an `untrusted` Routine do not make the reply row `untrusted`.
3. **Every path stores the same value.** Turn progress keeps the own trust of the run. The stored form reads it on each path: a sent Turn, a silent Turn, a failed model call, a failed send, the step limit, and recovery after a reset.
4. **The stored form keeps its shape.** A Turn that starts `untrusted` from carried state still stores its inputs and steps with Stubs, because its model read the marked row or Routine. Recovery and the step limit read the recorded start reason for this.
5. **Source Connections do not change.** A reply row keeps the Source Connections of its request and of the results of its steps.
6. **A Write-back follows the same rule** ([#1035](https://github.com/kacperborowieckb/billy/issues/1035)). The Write-back of a Brief, a follow-up, a Scheduled Task, or a Trigger run takes the own trust of its run. It is `untrusted` when the run has own outside text, when its steps or its sent text hold Untrusted Content, or when its stored prompt has the Prompt Origin `model_text`. An `untrusted` row that its Run block only quotes does not make it `untrusted`. The run still starts `untrusted` from that row (`carried_row`), so the Side Session rules apply to its calls. Recovery and a failure notice read the own trust from Turn progress. A waiting `untrusted` Proposal still makes the Write-back `untrusted`, as the Proposals rules say.
7. **A Compaction writes an `owner` Summary** ([#1036](https://github.com/kacperborowieckb/billy/issues/1036)). The `compaction` Model Task gets each `untrusted` row of the block as a Stub item: the row kind, the time, the names of the tools in the row, and its Source Connections. A Source Connection is named only as `web-search`, `page` (a host is outside text), or an MCP Catalog id, and any other string becomes `unknown_connection`. It gets no free text of the row. `owner` rows go in with their text. An `untrusted` earlier Summary gives no prose. The open items come from storage, as before. The prompt says that a Stub item is a marker of earlier activity and holds no facts. The new Summary is `owner` and holds no Source Connections. When a sent `owner` row still holds the Untrusted Content marker, the Summary stays `untrusted` with the Source Connections of the sent rows (the stricter result). After that Compaction, a Turn with no other carried state starts `owner`.

## Why

The rule of 0030 is correct while outside text is in the request: the model cannot ignore text that it can see. So a Turn that sends an `untrusted` row still starts `untrusted`. But its reply is Billy's own words for a request of the Owner. When that reply is stored `untrusted`, the next Turn starts `untrusted` from it, and so on. In production, one `find_mcp_tools` result on 2026-11-28 kept 512 later reply Turns `untrusted` (#1031).

## Accepted risk

A reply in Turn n+1 can repeat an instruction from an `untrusted` row of Turn n and be stored `owner`.

- While row n is sent, each Turn still starts `untrusted`, so the gate and the destination rule apply.
- The repeated text is Billy's own words. The value source rule of [0102](0102-gate-decides-by-value-source.md) still asks for each change whose values are not in the Owner words.
- After a Compaction, row n is gone, and the Summary holds no text from it (item 7).
- The Summary can hold `owner` text that repeats an `untrusted` row, for example a reply of item 2. This is Billy's own words, as above.

## Consequences

- The reply rows stop the chain at once: a Turn with no own outside text stores an `owner` reply.
- The Turn Trust Level still reads carried state. While an `untrusted` row is sent, each Turn starts `untrusted` and stores an `owner` reply. The next Compaction ends this: its Summary is `owner`.
- One-time effect, accepted in #1031: the first Compaction after the release of item 7 drops the prose of the current `untrusted` Summary. Notes, the Profile, and the open items keep what the Owner needs.
- The facts of an `untrusted` row do not reach the Summary. A later Turn reads them again with a tool.
- A Turn progress row from before the start reason existed has no recorded reason. Recovery then counts a marker in its recorded Turn Context Block as own outside text, the stricter result.
- A Side Session whose Run block quotes an `untrusted` row and that reads no outside text writes an `owner` Write-back, so a Brief or a follow-up does not continue the chain.
- Rows stored before this change keep their level.

## Revisit if

- A Trace shows a change that ran with no card from text that only an `untrusted` row held.
- A rule for each Turn only, which does not read carried state, is decided (option D of #1031).
