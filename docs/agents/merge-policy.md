# Merge policy

The repository owner's standing decision on who merges ([decision 0037](../decisions/0037-agent-merge-and-automations.md)). The general rules for using it are in army's `merge-policy` reference.

## Tiers

| Tier | What puts a change here | Gates | Who merges |
| --- | --- | --- | --- |
| Low | Docs, tests, and refactors with no behavior change | `Verify` passes | Agent |
| Medium | A behavior change outside the high list | `Verify` passes, CodeRabbit reviewed with no open threads, proof of the change in Testing | Agent |
| High | Anything on the high list | All medium gates | Repository owner |

**Proof (medium and high):** a change of app behavior in `apps/agent` needs control CLI proof (`.agents/skills/control-billy/SKILL.md`). Each other change needs a check that shows that the changed part works.

**High list:** auth and permissions, Owner proof, Approval, and Trust Level code; data migrations and destructive data changes; spending and billing; deploys, releases, and public publishing; `.github/workflows`, `.github/ship-pr.json`, rulesets, and secrets; decision records and this file.

Write the tier in the `Risk:` line of the PR template.

## Gate tool

```sh
npx kcd-skills@1.7.0 autopilot ship-pr <pr> --risk <low|medium|high>
```

It reads [`.github/ship-pr.json`](../../.github/ship-pr.json). Do not pass `--merge`: that merge does not name a commit. Upgrade the pinned version only in its own PR, which is high tier.

CodeRabbit has two names in that file. `coderabbit` is its check, which the medium and high tiers require, because a review with no findings submits no review object. `coderabbitai` is its login, listed under `notHuman` so that its approval never counts as the human approval of a high PR. No tier uses `notHuman`: the pinned tool treats every name under `reviewers` as a bot. Check this again when you upgrade the tool.

The tool also passes a `CodeRabbit` check that ended as skipped or neutral, which is not a review. Merge only when the check on the head commit ended as success with the title `Finished`:

```sh
gh api "repos/{owner}/{repo}/commits/<head-sha>/check-runs?check_name=CodeRabbit" --jq '.check_runs[] | .conclusion + " " + .output.title'
```

For another result, comment `@coderabbitai review` on the PR and wait, or hand the PR to the repository owner.

Read `<head-sha>` before you run the tool. When the tool then prints `ready-to-merge` and the check of that commit passes this rule, merge only that commit:

```sh
gh pr merge <pr> --squash --delete-branch --match-head-commit <head-sha>
```

## After merge

No post-merge check yet: no production Instance exists (#190). Add a running-version check here when one does.
