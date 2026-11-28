# 0044: An index of decision records stops number collisions

Status: accepted

Date: 2026-11-28

## Decision

[The index](README.md) lists each decision record on one line, in number order. `pnpm verify` fails when a number has two records, or when the index differs from the records and their headings.

## Why

The check of each branch sees only the records of that branch and of its base at that time. Two branches that take the same number add different files, so both pass and merge with no Git conflict ([#261](https://github.com/kacperborowieckb/billy/issues/261)). With the index, both add a line at the same position, so Git reports a conflict and GitHub blocks the second merge until its author updates the branch.

Two branches with different numbers can also conflict in the index. That costs one small merge.

Rejected: a ruleset that requires an up-to-date branch, because each merge then makes each other PR update and pass its checks again. Rejected: the issue number as the record number, because only a convention keeps it unique.

## Revisit if

- GitHub runs the checks on the merge result before each merge here, for example with a merge queue.
- Conflicts between records with different numbers cost frequent work.
