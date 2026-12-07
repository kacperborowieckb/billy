# Primitives catalog

A primitive is a building block that hides useful behavior behind a small interface. Record implemented primitives in [catalog.json](catalog.json).

For each primitive, record `id`, `purpose`, `roots`, and `docs`. Use a unique stable ID, existing repository-relative code paths, and the paths of the area docs and current accepted decision records that shape the primitive. Use `docs: []` when none applies.

Write `purpose` as a list of strings, with one sentence in each string. Then two changes to different rules of one primitive do not edit the same line.

A Git merge driver (`tools/merge-catalog.mjs`, set by `pnpm install`) merges `catalog.json` by primitive and by list item, so two changes that add different sentences, roots, or docs to one primitive merge with no conflict. It stops with a conflict when both sides change one list and either side removes or edits an item, when both sides change one list that repeats an item, and when one side removes a primitive that the other side changed. The driver merges all other primitives and fields. For each conflict, it names the primitive. For a conflict in a field, it also names the field and the changed list items. In the file, it puts `ours` and `theirs` conflict markers around the full value of each side, and then exits with a conflict. In a rebase, `ours` is the branch that you rebase onto. When the driver fails for a different reason, it puts the two full files between conflict markers. `tools/merge-catalog.test.mjs` checks this with real rebases. Run `pnpm install` once in a clone to set the driver.

Every workspace with a `package.json` must be covered by at least one primitive's roots. A root can name the workspace itself or an implementation path within it. Split entries when the code has distinct interfaces worth finding separately. Do not create a package for each entry.

The agent that adds or reshapes a primitive updates the catalog in the same change. When it adds an area doc, or adds or supersedes a decision record, it updates affected `docs` lists. Remove entries when their implementation is removed.

`pnpm verify` checks required fields, duplicate IDs, existing paths, current decision links, and workspace coverage. It cannot judge whether a purpose describes the code correctly. Agents must check that during implementation and review.

The [architecture](../product/architecture.md) defines Channel, Event, Schedule, Document, Skill, and Journal, and [CONTEXT.md](../../CONTEXT.md) defines their terms. These are planned concepts, not catalog entries or implemented interfaces. Add entries when their implementations exist.
