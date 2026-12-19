# Primitives catalog

A primitive is a building block that hides useful behavior behind a small interface. Record implemented primitives in [catalog.json](catalog.json).

For each primitive, record `id`, `purpose`, `roots`, and `docs`. Use a unique stable ID, existing repository-relative code paths, and the paths of the area docs and current accepted decision records that shape the primitive. Use `docs: []` when none applies.

Write `purpose` as a list of strings, with one sentence in each string. Then two changes to different rules of one primitive do not edit the same line.

A Git merge driver (`tools/merge-catalog.mjs`) merges `catalog.json` by primitive and by list item. Two changes that add different sentences, roots, or docs to one primitive merge with no conflict, unless a case in the list below applies. `pnpm install` sets the driver. Run it once in a clone.

The driver stops with a conflict in these cases:

- Both sides make different changes to one list, and one side removes, edits, or moves an item.
- Both sides make different changes to one list, and a version of the list repeats an item.
- Both sides add the same items to one list, at positions that do not agree.
- Both sides make different changes to one field that is not a list of strings.
- One side removes a primitive, and the other side changes it.

On a conflict, the driver still merges all other primitives and fields. For each conflict, it names the primitive. For a field, it also names the field, and for a list, the items. In the file, it puts `ours` and `theirs` conflict markers around the full value of each side. Conflicts next to each other share one block. A block at the end of a list or object also holds the last line of the entry before it, because that line gets a comma only on the side that keeps more entries. When all entries of a list or object are in conflict, the block holds the full list or object. Each choice of sides in the blocks gives valid JSON in the repository format, so a resolved file needs no format fix. In a rebase, `ours` is the branch that you rebase onto.

When the driver fails for a different reason, it puts the two full files between conflict markers.

`tools/merge-catalog.test.mjs` checks the merges and conflicts with real rebases, and the failure with a direct run of the driver.

Every workspace with a `package.json` must be covered by at least one primitive's roots. A root can name the workspace itself or an implementation path within it. Split entries when the code has distinct interfaces worth finding separately. Do not create a package for each entry.

The agent that adds or reshapes a primitive updates the catalog in the same change. When it adds an area doc, or adds or supersedes a decision record, it updates affected `docs` lists. Remove entries when their implementation is removed.

`pnpm verify` checks required fields, duplicate IDs, existing paths, current decision links, and workspace coverage. It cannot judge whether a purpose describes the code correctly. Agents must check that during implementation and review.

The [architecture](../product/architecture.md) defines Channel, Event, Schedule, Document, Skill, and Journal, and [CONTEXT.md](../../CONTEXT.md) defines their terms. These are planned concepts, not catalog entries or implemented interfaces. Add entries when their implementations exist.
