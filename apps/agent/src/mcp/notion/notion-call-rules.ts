import type { McpCatalogTool } from "../mcp-catalog.ts";

type McpCallRules = Pick<
  McpCatalogTool,
  | "argumentRequirement"
  | "confirmationArgument"
  | "modelNote"
  | "riskClassBySelection"
>;

const userConfirmed: McpCallRules = { confirmationArgument: "user_confirmed" };

export const notionCallRules: Readonly<Record<string, McpCallRules>> = {
  "notion-delete-pages": userConfirmed,
  "notion-delete-databases": userConfirmed,
  "notion-restore-version": {
    ...userConfirmed,
    modelNote:
      "Before you call this tool, call notion-get-version-changes for the same page, from the restore time to now. In the reply that asks for the Approval, list the changes that the restore undoes.",
  },
  "notion-update-page": {
    riskClassBySelection: {
      selector: "command",
      classes: { insert_content: "change" },
    },
    argumentRequirement: {
      selector: "command",
      requiredFor: {
        replace_content: "new_str",
        insert_content: "content",
        update_content: "content_updates",
        apply_template: "template_id",
        update_verification: "verification_status",
      },
    },
  },
};
