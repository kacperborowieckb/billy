# 0084: Usage records the cost of a model call, and background Budgets count cost

Status: accepted

Date: 2026-12-02

This record ships the cost rules of [0034](archive/0034-architecture-review-changes.md), "Budgets for background work count cost" ([#27](https://github.com/kacperborowieckb/billy/issues/27)). It changes [0017](archive/0017-scheduled-task-limits.md) and [0019](archive/0019-proactivity.md): the two daily Budgets for background work count USD. All other rules of those records stay in force.

## Findings

Checked on 2026-12-02 against the Cloudflare AI Gateway documentation, for the Claude routes of [0082](0082-model-route-format.md) with `MODEL_BILLING: "byok"`:

- AI Gateway returns no cost in a response header or body field. It returns only the ids of the log entry.
- The cost of a request is in the gateway logs (the `cost` field of the Logs API) and in the analytics. The documentation calls it an estimate from the tokens of the request. It arrives after the request, and a Turn cannot wait for it.
- A Worker can compute the same value from the tokens that the response already holds.

## Decision

- **Code computes the cost of each model step from its tokens.** The Model Gateway prices the input tokens that are not cached, the cached input tokens (cache reads), the cache write tokens, and the output tokens apart, each at its own price, and stores the sum in the `cost_usd` column of the Usage row. The Operator data points read the same value, so `cost_known` and the value match the Usage row. Usage does not depend on Analytics Engine for cost.
- **A model call that reports no tokens, or only zero token counts, has no known cost.** The Usage row has a null cost and the Operator data point has `cost_unknown` and 0, never a computed 0.
- **The prices are part of the route.** Each route of `MODEL_ROUTES` has `prices` in USD per million tokens: `inputUsdPerMillion`, `cachedInputUsdPerMillion`, `cacheWriteUsdPerMillion`, and `outputUsdPerMillion`. A route may add `longPrompt` with `aboveInputTokens` and the same four prices, for a model that charges more for a long prompt. The model and its prices change together, so they live in one value, and a route with no prices is refused at start. `cacheWriteUsdPerMillion` is the price of the one hour cache write that 0082 requests.
- **The values on 2026-12-02**, from the Anthropic pricing page: Haiku 5.5 is $0.10 input, $0.01 cached input, $0.20 cache write, and $0.50 output, and over 100,000 prompt tokens $0.50, $0.05, $1.00, and $2.50. Sonnet 5.5 is $2, $0.10, $4, and $10. They stay current by hand: the Operator changes the price in the same edit as the model. The gateway analytics, which show the cost of each request with the Owner Id as metadata, check the computed value.
- **The Budgets are cost Budgets.** `scheduledTaskDailyCostBudgetUsd` and `proactiveDailyCostBudgetUsd` replace the two token Budgets. Both are Behavior Config values in USD, and the first value of each is 1. The Budget check sums the recorded cost of the Model Task of the Owner since the start of the local day. [0118](0118-goal-plans-and-one-self-started-budget.md) replaces `proactiveDailyCostBudgetUsd` with `selfStartedDailyCostBudgetUsd` (0.5), which covers all work that Billy starts.
- **An unknown cost never makes a Budget unlimited.** A Usage row with no cost counts with a cost computed from its tokens at `unknownCostUsdPerMillionInputTokens` (2), `unknownCostUsdPerMillionCachedInputTokens` (0.1), and `unknownCostUsdPerMillionOutputTokens` (10), the Sonnet 5.5 prices. The sum is rounded to a billionth of a USD, so floating point error cannot keep a spent Budget under its limit. That covers every row that was recorded before this record. The fallback is an estimate: a cached input token counts at the cached price, and the rows have no cache write count, so tokens that were written to the cache can count at half of their price. A row with no token counts, or only zero token counts, counts `unknownCostUsdForCallWithNoTokens` (0.25 USD, about one large Sonnet call), so repeated calls that report nothing still use up the Budget.
- **`autoReviewDailyTokenBudget` stays a token Budget.** Decision 0034 names only the two Budgets for background work.
- **Records keep their old fields.** The Journal Entry `ScheduledTaskSkipped` and the Traces of a skipped Scheduled Task and of a proactive Turn now have `dailyCostBudgetUsd`, `costSpentUsd`, and `costSpentBeforeUsd`. Records that were written before this record keep `dailyTokenBudget`, `tokensSpent`, and `tokensSpentBefore`, and still decode. The fold reason `cost_budget` and the skip result `daily_cost_budget_spent` replace `token_budget` and `daily_token_budget_spent` for new records. The reason `token_budget` stays a valid value, so old Journal Entries and Traces still decode.

Reason: a Budget that adds all tokens with the same weight stops the work too early or too late, because a cached input token costs a small part of an input token. Reading the cost from the gateway logs needs a second request after the Turn, and the logs keep no bodies. A price in the route needs no extra call and keeps Usage the record of what a Turn cost.

## Rollback

Do not roll back to a version before this record once a proactive Turn, a skipped Scheduled Task, or a fold of a Proactive Message has been recorded. The old code cannot decode the new Journal and Trace fields, so it would fail when it reads those entries. Fix forward instead.

## Revisit if

AI Gateway returns the cost of a request in the response. Then the Model Gateway reads it and the prices stay only for the Budget fallback.
