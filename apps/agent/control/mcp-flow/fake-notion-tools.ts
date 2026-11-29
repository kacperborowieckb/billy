import type { FakeMcpTool } from "../fake-mcp-tools.ts";
import { notionCatalogEntry } from "./notion-profile-entry.ts";

const descriptionCharacters = 4000;

const text = { type: "string" };

const flag = { type: "boolean" };

const texts = { type: "array", items: text };

const objectSchema = (
  properties: Record<string, unknown>,
  required: readonly string[]
) => ({
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

const parent = {
  anyOf: ["page_id", "database_id", "data_source_id", "teamspace_id"].map(
    (field) => ({
      type: "object",
      properties: { [field]: text },
      required: [field],
    })
  ),
};

const documentedInputSchemas: Readonly<
  Record<string, Record<string, unknown>>
> = {
  "notion-search": objectSchema(
    {
      query: text,
      query_type: { type: "string", enum: ["internal", "user"] },
      filters: {
        type: "object",
        properties: {
          created_by_user_ids: texts,
          edited_by_user_ids: texts,
          title_only: flag,
        },
      },
      page_size: { type: "integer", minimum: 1, maximum: 50 },
    },
    ["query"]
  ),
  "notion-fetch": objectSchema({ id: text, include_file_urls: flag }, ["id"]),
  "notion-create-pages": objectSchema(
    {
      parent,
      pages: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            properties: {
              type: "object",
              additionalProperties: { type: ["string", "number", "null"] },
            },
            content: text,
            icon: text,
            cover: text,
            is_skill: flag,
          },
        },
      },
      creation_mode: { type: "string", enum: ["draft"] },
      allow_async: flag,
    },
    ["pages"]
  ),
  "notion-create-comment": objectSchema({ page_id: text, markdown: text }, [
    "page_id",
  ]),
  "notion-delete-pages": objectSchema(
    { page_ids: texts, user_confirmed: flag },
    ["page_ids"]
  ),
  "notion-delete-databases": objectSchema(
    { database_ids: texts, user_confirmed: flag },
    ["database_ids"]
  ),
  "notion-get-version-changes": objectSchema(
    { page: text, start_time: text, end_time: text },
    ["page"]
  ),
  "notion-restore-version": objectSchema(
    {
      page: text,
      time: text,
      include_inline_databases: flag,
      user_confirmed: flag,
    },
    ["page", "time"]
  ),
  "notion-update-page": {
    ...objectSchema(
      {
        page_id: text,
        command: {
          type: "string",
          enum: [
            "update_properties",
            "update_content",
            "replace_content",
            "insert_content",
            "apply_template",
            "update_verification",
          ],
        },
        properties: { type: "object" },
        new_str: text,
        content: text,
        template_id: text,
        verification_status: {
          type: "string",
          enum: ["verified", "unverified"],
        },
        content_updates: {
          type: "array",
          items: { $ref: "#/$defs/contentUpdate" },
        },
        allow_deleting_content: flag,
      },
      ["page_id", "command"]
    ),
    $defs: {
      contentUpdate: {
        type: "object",
        properties: {
          old_str: text,
          new_str: text,
          replace_all_matches: flag,
        },
        required: ["old_str", "new_str"],
      },
    },
  },
};

const destructiveWriteTools: ReadonlySet<string> = new Set([
  "notion-calendar-cancel-events",
  "notion-calendar-create-events",
  "notion-calendar-update-events",
  "notion-delete-comment",
  "notion-delete-databases",
  "notion-delete-pages",
  "notion-move-pages",
  "notion-resolve-suggested-edit",
  "notion-restore-version",
  "notion-send-message-to-session",
  "notion-spawn-session",
  "notion-stop-session",
  "notion-update-comment",
  "notion-update-data-source",
  "notion-update-folder",
  "notion-update-page",
  "notion-update-sidebar-tabs",
  "notion-upload-skill",
]);

const otherWriteTools: ReadonlySet<string> = new Set([
  "notion-complete-mcp-setup",
  "notion-convert-page-to-skill",
  "notion-convert-to-meetings-database",
  "notion-create-attachment",
  "notion-create-comment",
  "notion-create-database",
  "notion-create-file-upload",
  "notion-create-folder",
  "notion-create-meeting-note",
  "notion-create-pages",
  "notion-create-suggested-edit",
  "notion-create-view",
  "notion-duplicate-page",
  "notion-link-meeting-note-to-calendar-event",
  "notion-restore-pages",
  "notion-set-comment-reaction",
  "notion-set-discussion-resolved",
  "notion-update-enabled-skills",
  "notion-update-page-favorites",
  "notion-update-skill-settings",
  "notion-update-view",
]);

const annotationsOf = (name: string) => {
  if (destructiveWriteTools.has(name)) {
    return { readOnlyHint: false, destructiveHint: true };
  }
  return otherWriteTools.has(name)
    ? { readOnlyHint: false, destructiveHint: false }
    : { readOnlyHint: true, destructiveHint: false };
};

const descriptionOf = (name: string) => {
  const sentence = `${name.replaceAll("-", " ")}: reads or changes the Notion workspace of the signed-in user. `;
  return sentence
    .repeat(Math.ceil(descriptionCharacters / sentence.length))
    .slice(0, descriptionCharacters);
};

export const fakeNotionTools: readonly FakeMcpTool[] =
  notionCatalogEntry.tools.map(({ name }) => ({
    name,
    description: descriptionOf(name),
    inputSchema:
      documentedInputSchemas[name] ??
      objectSchema({ page_id: text, query: text }, []),
    annotations: annotationsOf(name),
  }));
