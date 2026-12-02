# 0067: The Compaction call has its own output limit

Status: superseded by the [Conversation and Turns area doc](../../areas/conversation-and-turns.md)

Date: 2026-11-30

Issue [#423](https://github.com/kacperborowieckb/billy/issues/423). The repository owner asked for the fix on 2026-11-30 and keeps thinking `high` on every route. This record supersedes one rule of [0035](0035-summary-open-items.md), "The limit applies to the prose". By that rule, `maxSummaryTokens` is the output limit of the model call. Code checks only the model output against it. All other rules of 0035 stay in force.

## Decision

- **Two limits in the Behavior Config.** `maxSummaryTokens` (1,500) limits the Summary prose. `compactionOutputTokenLimit` (8,000) is the output limit of each `compaction` call. It counts the thinking and the Summary.
- **Code checks the Summary alone.** It uses the reported text token count when the thinking tokens and the text tokens are both above zero. In every other case it estimates the count from the Summary text. The estimate is 1 token for each 3 UTF-8 bytes, rounded up.
- **A cut reply is refused.** A reply that reached the output limit is never stored, also when its text is short.
- **The rest does not change.** The prompt asks for at most 60% of `maxSummaryTokens`, then for at most 30%. Code records a refused block after two refusals. No other Model Task has an output limit.
- **The estimate is only for this check.** The rule of [0034](0034-architecture-review-changes.md) stays. The check that starts Compaction reads the input tokens that the provider reported. It estimates nothing.

## Why

DeepSeek V4.1 Flash thinks at `high` on every route, and the provider counts the thinking tokens as output tokens. With one limit of 1,500, the thinking used the room of the Summary. On the deployed Instance on 2026-11-30, two calls stopped at 1,500 output tokens. Code refused them, so the Conversation was not compacted. Earlier calls with no thinking used 641 to 817 output tokens, and the first call with thinking used 1,318.

**The value 8,000.**

- Room: after a Summary of 1,500 tokens, 6,500 tokens are left for thinking.
- Provider: in thinking mode, DeepSeek has a default output limit of 64,000 tokens and a maximum of 393,216 ([chat completion](https://api-docs.deepseek.com/api/create-chat-completion), read on 2026-11-30). The [model page](https://developers.cloudflare.com/workers-ai/models/deepseek-v4.1-flash-1017/) of Workers AI states a context of 1,048,576 tokens and no output maximum.
- Cost: output costs $1.20 per million tokens ([model page](https://developers.cloudflare.com/workers-ai/models/deepseek-v4.1-flash-1017/)). A reply at the limit costs at most $0.0096 in output. The two attempts for one block cost at most $0.0192.

**The estimate.** The [output schema](https://developers.cloudflare.com/workers-ai/models/deepseek-v4.1-flash-1017/sync-output.json) of Workers AI has `usage.completion_tokens_details.reasoning_tokens`, but no document says that the model always fills it. The AI SDK gives 0 thinking tokens when the field is absent, so 0 cannot mean "no thinking". DeepSeek gives about 0.3 tokens for an English character and 0.6 for a Chinese character ([token usage](https://api-docs.deepseek.com/quick_start/token_usage), read on 2026-11-30). One token for each 3 bytes gives 0.33 for an English letter and 1 for a Chinese character. For these two, the estimate is above the documented ratio.

## Rejected options

- **Thinking off for `compaction`.** The repository owner keeps `high`.
- **No output limit.** A call that does not stop would have no cost limit.
- **Check all output tokens against a larger limit.** The size of the Summary would then depend on how long the model thought.
- **Always estimate from the text.** A count of the provider is exact when the provider gives it.
- **Read the raw usage object of the provider.** It ties the Compaction to one wire format, and the estimate already covers an absent field.

## Known limits

- No real model run shows the thinking size of a Compaction. No run shows if Workers AI fills the thinking token count. A real model run needs the approval of the repository owner ([0037](../0037-agent-merge-and-automations.md)).
- Each attempt of a model call stops after 30 seconds. A reply that needs longer fails as a timeout, also under 8,000 tokens. The next check runs Compaction again.
- The estimate is not a bound for every language. A Summary a little over the limit can pass, and a Summary near the limit can be refused.

## Rollback

No stored format changes. A version before this record uses `maxSummaryTokens` as the output limit again.

## Revisit if

- The Operator metrics show a `compaction` call at 8,000 output tokens, or Compaction calls that fail as timeouts.
- A real model run shows that the thinking token count is wrong, for example not part of the output tokens.
- Another Model Task gets an output limit.
