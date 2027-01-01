# Contributing

## Setup and verification

Use Node.js 24.15.0 or later and the pnpm version in `package.json`.

Run `pnpm install --frozen-lockfile`. The prepare script installs the Lefthook hooks in a Git checkout. Each new worktree also needs this command before its first commit, because a worktree starts without `node_modules`. Before a commit, the hook runs `ultracite fix` on the staged files and stages its fixes, so lint and format problems show at the commit, not at the push. It skips files that the lint config ignores, for example generated files.

All worktrees of one clone share the hooks. A hook that cannot find Lefthook prints `Can't find lefthook in PATH` and stops the commit or the push. Then run `pnpm install --frozen-lockfile` in that worktree and try again.

GitHub CI is the only place that must run the full verification ([decision 0138](docs/decisions/0138-ci-runs-the-full-verification.md)). Before you push, run the test files of what you changed, for example `pnpm --filter @repo/agent exec vitest run test/goal-plans.test.ts`. The push hook runs `pnpm verify:push`: lint and formatting, the foundation check, `verify` of each changed workspace except the agent, and `verify:static` of the agent. It does not run the agent tests or the MCP flow. When army's `army-heavy` command is installed, the hook runs it through `army-heavy`, so that parallel agent runs share the CPU.

`pnpm verify` runs all the checks on one machine. Use it when CI cannot run, or to reproduce a CI failure that the test file alone does not show. Turborepo prints the output of failed tasks only, and it passes the agent variables to Vitest, so Vitest uses its short agent reporter. GitHub CI runs the checks of `pnpm verify` as parallel jobs, and its `Verify` job needs all of them. Run `pnpm fix` to apply automatic fixes of lint and formatting.

The gate also checks the [primitives catalog](docs/primitives/README.md) and [verification targets](docs/verification/README.md). Then Turborepo runs the `verify` script of each workspace that the branch changed (`turbo run verify --affected`). Each workspace guide in `docs/verification` names its checks. When you add a check to `pnpm verify`, add it to a CI job too.

Before its other checks, the gate writes 512 MiB to the temporary directory (`TMPDIR`, or `/tmp`) and removes it. When the write fails, it stops and names the directory, because the worker tests otherwise fail with `SQLITE_IOERR`. A tmpfs can have a quota for each user, so a write can fail while `df` shows free space. Free space there, or set `TMPDIR` to a folder on a disk.

To see why a CI run failed, run `pnpm ci:failures [pr-number]`. It prints the failed tests of each failed job, or the end of the log of the failed step, without color codes and timestamps. It also works while other jobs of the run are still in progress.

For tool configuration problems, run `pnpm exec ultracite doctor`.

## Scope and decisions

Create each workspace only at its stage, as [repository foundation](docs/decisions/0001-repository-foundation.md) describes. Read [repository foundation](docs/decisions/0001-repository-foundation.md) before changing the toolchain and [agent merge and automations](docs/decisions/0037-agent-merge-and-automations.md) before taking an external action.

A rule of the product lives in its [area doc](docs/areas/README.md). A change of a rule, also a fix after a live test, updates the area doc in the same PR, and the PR gives the reason. The built status of a rule is only in its area doc section; [CONTEXT.md](CONTEXT.md) terms give meanings and link to it. Add a decision record only when a later reader could ask "why X and not Y?" and Y was a real option, for example a store, a framework, a provider, or a security model. Include the decision, reason, rejected options, and a concrete condition for review. While the decision of an accepted record still holds, edit the record in place, for example to correct a fact, a link, or a detail. When the decision itself changes, supersede the record. Number and list each record as the [decision records index](docs/decisions/README.md) describes.

## Pull requests

Use the PR template. State the problem, resulting behavior, risk, reversibility, verification results, and cleanup work. Report checks you did not run and failures the change did not cause. Test expectation changes must follow the intended behavior and have an explanation.

Changes reach `main` only through a pull request with a passing `Verify` check. Set the risk tier in the System recap. The [merge policy](docs/agents/merge-policy.md) names the tiers, their gates, and who merges each one. The repository owner merges high PRs and controls publishing and releases.

## Friction, cleanup, and priorities

Search existing issues first. Use the friction form for a recurring, reproducible problem in this repository. Use the cleanup form for deferred work and state a testable Ready when condition. File one problem per issue and keep secrets and personal data out of it.

Give each issue a priority:

- P0: A current failure blocks users or agent work. Work on it first.
- P1: A recurring problem causes substantial work. Address it this week.
- P2: Useful work after higher-priority issues.
- P3: Optional improvement that can wait for related work.

Use `needs-decision` when an issue needs an owner decision. Record the question and wait for the answer before dependent work. Work on the highest-priority unblocked issue first. Record skipped friction and its reason as `friction-skipped`.

The forms record priority and decision status in the issue body. Apply the matching `friction`, `friction-skipped`, `P0` through `P3`, and `needs-decision` labels during triage. Agents file and label issues as part of PR work and of the [sweeps](docs/agents/sweeps.md); the repository owner resolves decision-marked issues. Every issue an agent files gets a priority label.
