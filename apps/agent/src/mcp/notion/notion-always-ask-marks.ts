import type { McpAlwaysAskMarks, McpCallScope } from "../mcp-always-ask.ts";

const always: McpCallScope = { _tag: "Always" };

const whenSet = (argument: string): McpCallScope => ({
  _tag: "WhenSet",
  argument,
});

const deletion: McpAlwaysAskMarks = { deletion: always };

const send: McpAlwaysAskMarks = { send: always };

const notionId = "[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}";

const reachesPeople: McpAlwaysAskMarks = {
  send: {
    _tag: "WhenTextMatches",
    rules: [
      { pattern: "user://|<mention-user|space_permission_group" },
      { pattern: notionId, under: "properties" },
    ],
  },
};

const viewSettings: McpAlwaysAskMarks = {
  permissionChange: whenSet("configure"),
};

export const notionAlwaysAskMarks: Readonly<Record<string, McpAlwaysAskMarks>> =
  {
    "notion-delete-pages": deletion,
    "notion-delete-databases": deletion,
    "notion-delete-comment": deletion,
    "notion-calendar-cancel-events": deletion,
    "notion-restore-version": deletion,
    "notion-update-folder": deletion,
    "notion-update-data-source": deletion,
    "notion-update-page": {
      ...reachesPeople,
      deletion: whenSet("allow_deleting_content"),
    },
    "notion-create-pages": reachesPeople,
    "notion-create-meeting-note": reachesPeople,
    "notion-create-database": reachesPeople,
    "notion-create-comment": send,
    "notion-update-comment": send,
    "notion-set-comment-reaction": send,
    "notion-create-suggested-edit": send,
    "notion-calendar-create-events": send,
    "notion-calendar-update-events": send,
    "notion-spawn-session": send,
    "notion-send-message-to-session": send,
    "notion-move-pages": { permissionChange: always },
    "notion-create-view": viewSettings,
    "notion-update-view": viewSettings,
    "notion-update-skill-settings": { permissionChange: always },
  };
