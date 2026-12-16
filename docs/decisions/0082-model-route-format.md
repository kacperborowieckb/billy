# 0082: Each model route has a format, and a Claude route uses the Anthropic format

Status: accepted

Date: 2026-12-02

This record adds rules to [0005](0005-model-transport-and-billing.md) and [0034](archive/0034-architecture-review-changes.md). All their rules stay in force: all model calls go through AI Gateway, `MODEL_ROUTES` is the one model configuration, and the billing mode is part of the Model Credentials.

[0114](0114-night-review.md) adds the Model Tasks `memory_review` and `outcome_review` to the `secondary` route of the repository value. [0118](0118-goal-plans-and-one-self-started-budget.md) adds `goal_planning` to the same route. [0119](0119-quiet-looks-and-the-back-off-of-a-goal.md) adds `quiet_look` to it. [0120](0120-reminder-check.md) adds `reminder_check` to it. [0121](0121-goal-job.md) adds `goal_job` to it.

[0115](0115-core-and-deferred-tools.md) adds a second cache breakpoint to the `anthropic` format, at the end of the system text ([#979](https://github.com/kacperborowieckb/billy/issues/979)). It also adds the optional field `toolReferences` to an `anthropic` route ([#982](https://github.com/kacperborowieckb/billy/issues/982)): `false` says that the route has no support for tool references, so Billy sends it each tool definition in full. With no such field, the route has the support. An `openai` route never has it.

## Decision

- **A route has a format.** Each route of `MODEL_ROUTES` names its `format`: `openai` or `anthropic`. There is no default format, as there is no default route.
- **`openai`** calls `<AI_GATEWAY_URL>/chat/completions` with the OpenAI chat format, as before. It is the format of Workers AI models such as DeepSeek V4.1 Flash. Its `reasoningEffort` is `none`, `low`, `medium`, or `high`, sent as `reasoning_effort`.
- **`anthropic`** calls `<AI_GATEWAY_URL>/messages` with the Anthropic Messages format, with the same token (`Authorization: Bearer`) and the same AI Gateway headers. Its `model` is the AI Gateway name, for example `anthropic/claude-sonnet-5.5`. Its `reasoningEffort` is `low`, `medium`, or `high`, sent as `output_config.effort`. `none` is refused, because the current Claude models do not turn thinking off. Each request asks for automatic prompt caching with a lifetime of one hour (top-level `cache_control: {type: "ephemeral", ttl: "1h"}`), the cache lifetime that decision [0033](archive/0033-prompt-and-conversation-architecture.md) plans for, and it sends no `x-api-key`. A request with no output limit of its own sends `max_tokens` 16,000.
- **Billing stays one setting.** `MODEL_BILLING: "byok"` makes AI Gateway use the stored provider key for every route. A Workers AI model still answers with `cf-aig-no-wholesale: true` (live check, 2026-12-02), so a table can mix an `anthropic` route on the Operator's key with an `openai` Workers AI route.

- **Repository value.** The repository owner chose this table on 2026-12-02 to try Claude on the deployed Instance, with `MODEL_BILLING: "byok"` and effort `medium` on every route:
  - `primary`, Claude Haiku 5.5: `reply` and `compaction`, the frequent calls.
  - `secondary`, Claude Sonnet 5.5: `scheduled_task`, `proactive`, `style_writer`, `memory_review`, `outcome_review`, `goal_planning`, `quiet_look`, `goal_job`, `reminder_check`, and `eval_judge`.
  - `reviewer`, Claude Sonnet 5.5: `auto_review`, a stronger model than the reply model, as decision [0039](archive/0039-auto-review.md) plans.

  An estimate from the measured request size (about 11,000 input tokens for each Owner message Turn) gives about $0.31 a day for an Owner with 25 messages a day.

- **Local fakes.** The fake AI Gateway of `pnpm control` answers `/messages` as well, so `request`, `dev`, and `mcp-flow` run the Claude routes of the repository table with scripted answers.

## Why

The repository owner wants to run Billy on the monthly Claude API credit of their Claude plan. That credit pays only for direct Claude API calls, which AI Gateway makes with the stored key (BYOK).

A live check on 2026-12-02 through the gateway `assistant` with the stored key showed:

- On `/chat/completions`, a Claude model never used the prompt cache: two identical calls of 16,420 input tokens read 0 cached tokens, also with a `cache_control` part in the system message.
- On `/messages`, the second identical call read 16,418 of 16,420 input tokens from the cache.
- A Billy request through this provider code, with a tool call and two Turns of about 10,000 input tokens each, read about 99% of its input from the cache from the second model call on.

Without the cache, Claude Sonnet input costs about 20 times as much, so a Claude route on the OpenAI format would spend the credit fast. The Anthropic format also carries `effort` and the thinking blocks of a tool loop in the form that Claude expects.

The default cache lifetime of Claude is 5 minutes, and an Owner often writes again after more than 5 minutes. A one-hour cache write costs 2 times the input price, against 1.25 times for 5 minutes, and a read costs 0.1 times. When the next call comes within 5 minutes, both lifetimes serve it, and the one-hour cache costs a little more (2.1 against 1.35 times the input price). When it comes after 5 minutes and within the hour, the 5-minute entry has expired: the one-hour cache costs 2.1 times, and the 5-minute cache writes again for 2.5 times. Most Owner messages come more than 5 minutes apart.

The 128,000 tokens that the AI SDK provider sends as `max_tokens` for a Claude model with no limit can hit the output token rate limit of a new Claude API account, which counts `max_tokens` when a request starts. 16,000 is enough for a reply, and Compaction keeps its own lower limit.

## Known limits

- AI Gateway names the newest Claude models with a dot (`anthropic/claude-sonnet-5.5`). The dashed name (`anthropic/claude-sonnet-5-5`) answers `Model not found`. The AI SDK provider does not know the dotted name, so it uses its generic settings for a current Claude model.
- No Eval ran with a Claude route. The repository owner paused paid Evals while Billy runs on the Claude credit.

## Revisit if

- AI Gateway adds prompt caching to `/chat/completions` for Claude models.
- A Claude reply needs more than 16,000 output tokens, or the rate limit of the account allows a higher default.
