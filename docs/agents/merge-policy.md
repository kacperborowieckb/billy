# Merge policy

The repository owner's standing decision on who merges ([decision 0037](../decisions/0037-agent-merge-and-automations.md)). The general rules for using it are in army's `merge-policy` reference.

## Tiers

| Tier | What puts a change here | Gates | Who merges |
| --- | --- | --- | --- |
| Low | Docs, tests, and refactors with no behavior change | `Verify` passes | Agent |
| Medium | A behavior change outside the high list | `Verify` passes, CodeRabbit reviewed with no open threads, proof in Testing: for a change of app behavior in `apps/agent`, control CLI proof (`.agents/skills/control-billy/SKILL.md`); for each other change, a check that shows that the changed part works | Agent |
| High | Anything on the high list | All medium gates | Repository owner |

**High list:** auth and permissions, Owner proof, Approval, and Trust Level code; data migrations and destructive data changes; spending and billing; deploys, releases, and public publishing; `.github/workflows`, `.github/ship-pr.json`, `tools/merge-pr.mjs`, rulesets, and secrets; decision records and this file.

Write the tier in the `Risk:` line of the PR template.

## Merge script

```sh
node tools/merge-pr.mjs <pr> --risk <low|medium|high>
```

Agents merge only with this script. It runs the pinned gate tool, which reads [`.github/ship-pr.json`](../../.github/ship-pr.json). It merges only when the tool prints `ready-to-merge`, and only the commit that was the PR head before the tool ran. The pinned version is in [the script](../../tools/merge-pr.mjs). Upgrade it only in its own PR, which is high tier.

The script prints the gate decision step and, after the merge, `Merge command finished for #<pr> at head <sha>`. It passes `--delete-branch=false`, because with `--delete-branch` `gh` 2.99 and later removes a clean linked worktree that has the merged branch checked out, with its ignored files. For a PR from the same repository, the script tries to delete the remote branch with `git push --force-with-lease`. It deletes only when the PR is merged and the remote branch still points to the merged head at the moment of the delete, and only when `origin` is the repository that `gh` uses, and never for a fork PR or a queued PR. It keeps the local branch and its worktree.

A branch can change the script or the config file and remove a gate. Run the script only from a checkout in which both files are the same as on `main`. The script stops when one of them differs. Then use a checkout of the current `main`, for example `git worktree add --detach <folder> origin/main`.

CodeRabbit has two names in the config file. `coderabbit` is its check, which the medium and high tiers require, because a review with no findings submits no review object. `coderabbitai` is its login, listed under `notHuman` so that its approval never counts as the human approval of a high PR. No tier uses `notHuman`: the pinned tool treats every name under `reviewers` as a bot. Check this again when you upgrade the tool.

The tool also passes a `CodeRabbit` check that ended as skipped or neutral, which is not a review. For medium and high, the script also requires that the check of the `coderabbitai` app on that commit ended as success with the title `Finished`. For another result, comment `@coderabbitai review` on the PR and wait, or hand the PR to the repository owner.

## After merge

No post-merge check yet: no production Instance exists (#190). Add a running-version check here when one does.
