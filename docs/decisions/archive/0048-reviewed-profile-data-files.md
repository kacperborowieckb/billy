# 0048: A Reviewed Profile is one data file that a command drafts

Status: superseded by the [MCP Connections area doc](../../areas/mcp-connections.md)

Date: 2026-11-28

Issues [#289](https://github.com/kacperborowieckb/billy/issues/289) and [#276](https://github.com/kacperborowieckb/billy/issues/276). This record extends [0036](0036-mcp-connections.md) and [0046](0046-annotation-risk-classes.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0036](0036-mcp-connections.md), "The MCP Catalog is code": the entries are typed code.
- [0036](0036-mcp-connections.md), "The Notion entry (#158)" and "The Notion pins": the paths of the Notion code, a summary template for every tool but search and fetch, and the list of tools that the Catalog does not hold.
- [0036](0036-mcp-connections.md), "The Operator reviews definitions": the Operator adds the fingerprints to the entry by hand.

## Facts that the decision uses

- The Notion entry needed about 9 TypeScript files, a summary template for each tool, and pins in code. At that cost, 50 to 100 servers are not possible.
- `mcpApprovalSummaryOf` writes a generic line, with the tool name and the first two scalar arguments, for a tool with no template.
- Annotations give the class of an MCP call at run time ([0046](0046-annotation-risk-classes.md)). A `riskClass` in a profile replaces that class, and for a tool with no pin it stays after the server changes its annotations.
- A pin covers the description and the input schema, not the annotations.

## Decision

- A Reviewed Profile is one JSON file, `apps/agent/src/mcp/profiles/<catalog id>.json`. One function decodes it with the `McpCatalogEntry` Schema, which refuses unknown keys, and gives the MCP Catalog entry. A list in `reviewed-profiles.ts` imports each file. A test fails when the list and the folder differ.
- `pnpm control mcp-fingerprints --write-profile` drafts the file from the tool copy that the Operator route gives. For each tool it writes the name and a `drafted` record: the class that the annotations give, and the fingerprint. Run-time code does not read the record.
- The draft writes no `riskClass`. So the draft never changes the class of a call, and a server that raises a class is followed. The Operator adds `riskClass` only for an exception.
- The draft proposes a pin for a `read` tool with no `drafted` record, and for a tool that became a `read` tool, and moves the pin of a `read` tool whose definition changed. It keeps the old pin of any other tool, which fails closed. It does not pin again a `read` tool whose pin the Operator removed.
- The draft never removes a tool. A tool that the server no longer lists keeps its `drafted` record, marked `absent`, so a removed pin does not come back when the server lists the tool again. A test asks for either a `drafted` record that is not `absent`, or a `reasonToKeep`, for each tool.
- A second draft with no change writes nothing and says so. After a change, the command prints only the changes and the changed definitions. Each draft also prints the tool names that a profile cannot list, which are not a change.
- A summary template is optional. A profile has one only where the generic line is not clear.
- The Notion profile keeps the classes, marks, call rules, templates, result ids, and the 18 pins of the code entry. Its `drafted` records come from the stored definitions of the workspace review of 2026-11-28 ([#263](https://github.com/kacperborowieckb/billy/issues/263)). It adds the five tools of that list that the entry did not have, with no pin, class, or mark. Two of them get a template. The three listed tools that the workspace did not give keep their entry with a reason.

## Why

A review of a server must be one command and one diff. The Operator decides only the exceptions. A draft that wrote classes or silently moved the pin of a write tool would take a safety decision that nobody reviewed.

## Known limits

- The five new Notion tools have no pin, so their definitions are Untrusted Content. The Operator can pin them after a review.
- `notion-update-sidebar-tabs` can remove tabs and shortcuts. It is `needsApproval` by its annotations. It has no `deletion` mark, so a server that later marks it not destructive makes it `change`. The draft shows that change.
- A change of the annotations alone does not change a pin. The draft prints it.
- A new server needs one line in `reviewed-profiles.ts`.
- No real Notion server ran the draft command.

## Rejected options

- **Write `riskClass` for each tool in the draft.** It replaces the live annotations, so a server that raises a class is not followed.
- **Pin every tool in the draft.** A pin makes a definition trusted, and the review of #289 asks for pins of reads only.
- **A second file for the draft record.** One server then needs two files that can differ.
- **A generated list of profiles.** It adds a command and a generated file to save one line for each server.

## Revisit if

- The one line for each server in `reviewed-profiles.ts` slows the addition of servers.
- Owner-added servers ([#252](https://github.com/kacperborowieckb/billy/issues/252)) need a profile that is stored data.

## Rollback

Revert the commit. The change moves no stored data and adds no migration. A Connection of Notion stays, because the catalog id does not change.
