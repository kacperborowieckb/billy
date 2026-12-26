# Merge policy

The repository owner's standing decision on who merges ([decision 0037](../decisions/0037-agent-merge-and-automations.md)). The general rules for using it are in army's `merge-policy` reference.

## Tiers

| Tier | What puts a change here | Gates | Who merges |
| --- | --- | --- | --- |
| Low | Docs, tests, and refactors with no behavior change | `Verify` passes | Agent |
| Medium | A behavior change outside the high list | `Verify` passes, the agent review passed, no open CodeRabbit threads when CodeRabbit reviewed, proof in Testing: for a change of app behavior in `apps/agent`, control CLI proof (`.agents/skills/control-billy/SKILL.md`); for each other change, a check that shows that the changed part works | Agent |
| High | Anything on the high list | All medium gates | Repository owner |

**High list:** auth and permissions, Owner proof, Approval, and Trust Level code; data migrations and destructive data changes; spending and billing; deploys, releases, and public publishing; `.github/workflows`, `.github/ship-pr.json`, `tools/merge-pr.mjs`, rulesets, and secrets; decision records and this file.

Write the tier in the `Risk:` line of the PR template.

## Merge script

```sh
node tools/merge-pr.mjs <pr> --risk <low|medium|high>
```

Agents merge only with this script. It runs the pinned gate tool, which reads [`.github/ship-pr.json`](../../.github/ship-pr.json). It merges only when the tool prints `ready-to-merge`, and only the commit that was the PR head before the tool ran.

The script also refuses a PR whose head does not contain the current `main`. `Verify` then tested the merge result, not a combination that `main` has since left behind. Rebase the branch onto `main`, push, wait for `Verify`, and run the script again. A GitHub merge queue is not available, because the repository belongs to a personal account, and the ruleset keeps `strict_required_status_checks_policy` false. The script holds a lock folder (`merge-pr.lock` in the Git common directory) from that check until the merge command ends, so runs that share one clone and its worktrees merge one at a time. Runs in separate clones or on other machines, and owner merges in the web interface, are not covered. The pinned version is in [the script](../../tools/merge-pr.mjs). Upgrade it only in its own PR, which is high tier.

The script prints the gate decision (step, reason, and details) and, after the merge command, `Merge command finished for #<pr> at head <sha>`. It passes `--delete-branch=false`, because with `--delete-branch` `gh` 2.99 and later removes a clean linked worktree that has the merged branch checked out, with its ignored files. The script deletes no branch, so the local branch and its worktree stay. Delete the remote branch of a merged PR with the repository's automatic head-branch deletion, or by hand.

A branch can change the script or the config file and remove a gate. Run the script only from a checkout in which both files are the same as on `main`. The script stops when one of them differs. Then use a checkout of the current `main`, for example `git worktree add --detach <folder> origin/main`.

The pinned tool needs a reviewer signal for the medium and high tiers: a check or a review whose name the config file lists under `reviewers`. The config file lists `Verify`, the check that the ruleset requires. The tool stops when a listed check is missing, and CodeRabbit does not add a check to every head. The script, not the tool, is the CodeRabbit gate (below). `coderabbitai` is the CodeRabbit login, listed under `notHuman` so that its approval never counts as the human approval of a high PR. No tier uses `notHuman`: the pinned tool treats every name under `reviewers` as a bot. Check this again when you upgrade the tool.

The tool also stops while a check is still running or a review thread is open. Thus a running CodeRabbit check or an open CodeRabbit thread stops the merge in the tool and again in the script.

CodeRabbit is an extra reviewer, not a required one. Its free trial ended, so it reviews only some PRs: on most PRs its check ends as skipped ("manual review required") or neutral ("Review rate limited"). The agent review (army's `branch-review`) is the required review. For medium and high, the script reads the `coderabbitai` check on the head commit:

- Still running: the script stops. Wait for the check to finish.
- Skipped, neutral, or no check: CodeRabbit did not review. The script goes on without it. Do not request a CodeRabbit review and do not wait for one, because the reviews are limited.
- Success with the title `Finished`: CodeRabbit reviewed. The script stops while a review thread that CodeRabbit started is open. Fix or answer each thread, and resolve it.
- Another result: the script stops. Hand the PR to the repository owner.

## After merge

The repository owner's production Instance exists and is in use. Deploys stay the repository owner's decision: an agent deploys only when the repository owner asks it to.

A merge does not deploy, so the only check after a merge is `Verify` on `main`.

When the repository owner asks for a deploy, follow [Deploy an Instance](../verification/agent.md#deploy-an-instance). It is the one deploy procedure, and it uses `./billy setup`. Never run a plain `wrangler deploy` for an Instance: it replaces the settings of the Operator. The deploy is done only when setup says "Billy is updated" or "Billy is up to date". When it stops with a different text, tell the repository owner and do not report the deploy as done.
