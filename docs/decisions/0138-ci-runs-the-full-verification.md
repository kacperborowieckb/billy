# 0138: CI runs the full verification, and the push hook runs the fast checks

Status: accepted

Date: 2026-12-24

This record replaces the rule of [0001](0001-repository-foundation.md) that the push hook and GitHub CI run the same `pnpm verify` command. The repository owner asked for the change on 2026-12-24.

## Decision

- GitHub CI is the only required full verification. `main` still takes only a pull request with a passing `Verify` check.
- The push hook runs `pnpm verify:push`: lint and formatting, the foundation check, `verify` of each changed workspace except the agent, and `verify:static` of the agent.
- Before a push, the author runs the test files of the change.
- `pnpm verify` stays. It runs all the checks on one machine when CI cannot run, or to reproduce a CI failure.

## Why

In 17 tickets of 2026-12-23 and 2026-12-24, agents ran the full verification on this machine 42 times, for about 8 to 9 minutes each. That was 28% of their working time. CI then ran the same checks again on the same commit in about 6 minutes.

At least 16 of the local runs failed. Some found real faults. Others were flaky tests, or tests that timed out because two full runs shared the machine. CI jobs do not share a machine, so they do not have that failure.

The merge gate does not change. A fault that only the full verification finds now shows in CI, a few minutes after the push.

## Rejected options

- **Keep the full run in the hook and queue it.** `army-heavy` already limits the parallel runs. The second run of the same checks stays.
- **Remove the push hook.** Lint, type, and foundation faults are cheap to find before the push, and each one otherwise costs a CI run.
- **Run only the tests that Vitest finds as related.** The `worker` tests load the whole Worker, so almost each source file relates to almost each test file.

## Revisit if

- More than one in four pull requests needs a second CI run for a fault that the focused tests did not find.
- GitHub Actions stops being free for this repository.
