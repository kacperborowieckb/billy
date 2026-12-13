# 0090: Each Owner has a daily and a monthly cost limit that covers all Turns

Status: accepted

Partly superseded: [0109](0109-trigger.md): the checks of a Trigger go on and add Usage at a reached window, and a fire then sends a plain line from code.

Date: 2026-12-04

This record answers [#561](https://github.com/kacperborowieckb/billy/issues/561). The spec is [#568](https://github.com/kacperborowieckb/billy/issues/568). It adds a limit outside the cost Budgets of [0084](0084-model-call-cost-and-cost-budgets.md). All rules of 0084 stay in force: the Budgets for background work stay and work inside the new limit.

[0106](0106-file-intake.md) adds a check before each file extraction.

[0114](0114-night-review.md) adds a check before each call of the Night Review.

## Decision

- **Two windows.** The Owner Cost Limit has a daily window (the local day) and a monthly window (the local calendar month). Both use the time zone rule of the Budgets.
- **Everything counts.** Each window sums the recorded cost of every Usage row of the Owner, for all Model Tasks except `eval_judge`, with the unknown-cost fallback and the rounding of 0084.
- **Defaults.** The Behavior Config has `ownerDailyCostLimitUsd` (3), `ownerMonthlyCostLimitUsd` (30), and `ownerCostLimitWarningShare` (0.8). They are first values, to be reviewed with the real Usage of the testers.
- **Only the Operator changes a limit for one Owner.** A value is a USD number, `unlimited`, or the default. The Operator reads and sets it through an Operator route and `pnpm control cost-limit`. The Owner has no tool for it, because an Owner who can raise their own limit has no limit.
- **A check before each model Turn.** The reply Turn, the Scheduled Task Turn, and the Proactive Turn (the Brief included) check both windows before the model call. A Turn that already used steps (a restart) is not checked. Side tasks inside a Turn that passed the check, and the Turn after an Approval answer, run without a check. The limit is soft by at most the cost of one Turn.
- **At the limit, no model call for that Turn kind.** A reply Turn gets a fixed text from code with the window and the reset time. A Scheduled Task is skipped with a notice that names the window. A Proactive Turn and the Brief are skipped with no message. Anything that needs no model call keeps running, for example a Reminder with `SendText`.
- **One warning for each window.** After a reply Turn, code sends a fixed warning once for each window start when the spent cost is at or over the warning share. Background Turns never send it, so Quiet Hours hold.
- **Records.** The Journal Entries `OwnerCostLimitReached` and `OwnerCostLimitWarned` and an Operator metric record each reached limit and each warning, with no Owner text. No new Trace kind: a Trace result is a checked column, and a rebuild of that table needs a migration that the Journal Entry makes unnecessary.

Reason: the Operator pays for testers, and a cap that only covers background work leaves the main path unbounded. Two windows follow the way that usage limits already work for people: the daily window stops a loop in hours, and the monthly window caps the bill. A check at the start of a Turn needs no new path in the model loop, and a soft limit by one Turn is cheaper than a hard stop in the middle of a reply that leaves a half done change. Code writes the texts, so the stop costs nothing and cannot fail.

## Rejected options

- **A monthly limit only.** One heavy day can use the whole month, and a tester then waits for weeks.
- **A daily limit only.** It stops a loop in hours but does not cap the monthly bill.
- **A silent stop, or a notice once a day.** The Owner cannot tell a stopped Billy from a broken one.
- **A limit that the Owner changes in the chat.** A tester could raise their own limit, which removes the cap.
- **A hard stop in the middle of a Turn.** It can leave a half done change. A check at the start costs at most one Turn more.
- **A new Trace kind.** A Trace result is a checked column, and the Journal Entries and the metric already hold the facts.

## Rollback

The new table is additive. Do not roll back to a version before this record once an Owner Cost Limit was recorded: the old code cannot decode the new Journal Entries. Fix forward instead.

## Revisit if

The defaults stop too early or too late for real testers, an Owner needs to see their own usage in the chat, or the hosted product bills the Usage and needs a limit by plan.
