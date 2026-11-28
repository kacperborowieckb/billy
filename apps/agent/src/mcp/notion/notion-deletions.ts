import type { McpDeletion } from "../mcp-deletion.ts";

const always: McpDeletion = { _tag: "Always" };

export const notionDeletions: Readonly<Record<string, McpDeletion>> = {
  "notion-delete-pages": always,
  "notion-delete-databases": always,
  "notion-delete-comment": always,
  "notion-calendar-cancel-events": always,
  "notion-restore-version": always,
  "notion-update-folder": always,
  "notion-update-data-source": always,
  "notion-update-page": {
    _tag: "WhenSet",
    argument: "allow_deleting_content",
  },
};
