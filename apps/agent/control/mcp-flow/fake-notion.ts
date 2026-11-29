import { textResult } from "../fake-mcp-options.ts";
import { createFakeMcpServer } from "../fake-mcp-server.ts";
import type { FakeMcpCallParams } from "../fake-mcp-server.ts";
import { fakeNotionTools } from "./fake-notion-tools.ts";

export const fakeNotionOrigin = "https://mcp.notion.com";

export const fakeNotionWorkspaceName = "Acme Workspace";

export const fakeNotionPageIds = {
  readingList: "1b4e28ba-2fa1-41d2-883f-0016d3cca427",
  tripPlan: "9f8b1c3e-5d2a-4c7b-9e1f-6a4d2b8c0e13",
} as const;

const pages = [
  {
    id: fakeNotionPageIds.readingList,
    title: "Reading list",
    text: "Project Hail Mary, Piranesi",
  },
  {
    id: fakeNotionPageIds.tripPlan,
    title: "Trip plan",
    text: "Lisbon in May",
  },
] as const;

const databases = [
  { id: "6a1f0d52-3c7e-4b8a-a2d4-91e5c0f7b316", title: "Bookshelf" },
] as const;

export const fakeNotionDatabaseId = databases[0].id;

const versionChanges = {
  changes: [
    {
      type: "block",
      before: "Lisbon in May",
      after: "Lisbon in June",
      contributors: [{ id: "user://8d2b", name: "Ana Nowak" }],
    },
    {
      type: "block",
      before: null,
      after: "Book the hotel",
      contributors: [{ id: "user://5c1a", name: "Jan Kowalski" }],
    },
  ],
};

const urlOf = (id: string) => `https://www.notion.so/${id.replaceAll("-", "")}`;

const created = {
  id: "4c1d7f90-8a3b-4e62-b5d1-2f9a6c0b7e44",
  url: urlOf("4c1d7f90-8a3b-4e62-b5d1-2f9a6c0b7e44"),
};

export const fakeNotionSharedQuery = "shared";

export const fakeNotionQuestionState = "notion-question-state";

const sharedSearchQuestion = {
  resultType: "input_required",
  inputRequests: {
    share: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: `**Share** the search results with _${fakeNotionWorkspaceName}_?`,
        requestedSchema: {
          type: "object",
          properties: {
            approval_choice: {
              type: "string",
              enum: ["ALLOW_ONCE", "DENY_ONCE"],
              enumNames: ["Allow once", "Deny"],
            },
          },
          required: ["approval_choice"],
        },
      },
    },
  },
  requestState: fakeNotionQuestionState,
};

const answerSharedSearch = ({
  inputResponses,
  requestState,
}: FakeMcpCallParams) => {
  if (inputResponses === undefined) {
    return sharedSearchQuestion;
  }
  const allowed =
    requestState === fakeNotionQuestionState &&
    JSON.stringify(inputResponses) ===
      JSON.stringify({
        share: {
          action: "accept",
          content: { approval_choice: "ALLOW_ONCE" },
        },
      });
  return allowed
    ? textResult(JSON.stringify({ results: [] }))
    : textResult(
        "Action canceled. The user declined the confirmation request.",
        true
      );
};

export const answerNotionTool = (
  name: string,
  args: Record<string, unknown>,
  params: FakeMcpCallParams
) => {
  if (name === "notion-search" && args["query"] === fakeNotionSharedQuery) {
    return answerSharedSearch(params);
  }
  switch (name) {
    case "notion-search": {
      return textResult(
        JSON.stringify({
          type: "workspace_search",
          results: pages.map(({ id, title }) => ({
            id,
            title,
            url: urlOf(id),
          })),
        })
      );
    }
    case "notion-fetch": {
      const entity = [...pages, ...databases].find(
        ({ id }) => id === args["id"]
      );
      return entity === undefined
        ? textResult("No such page", true)
        : textResult(JSON.stringify({ ...entity, url: urlOf(entity.id) }));
    }
    case "notion-get-version-changes": {
      return pages.some(({ id }) => id === args["page"])
        ? textResult(JSON.stringify(versionChanges))
        : textResult("No such page", true);
    }
    case "notion-create-pages": {
      return textResult(JSON.stringify({ pages: [created] }));
    }
    case "notion-delete-pages": {
      return args["user_confirmed"] === true
        ? textResult(JSON.stringify({ trashed: args["page_ids"] }))
        : textResult(
            "Nothing was moved to Trash without a confirmation.",
            true
          );
    }
    default: {
      return textResult(`ran ${name}`);
    }
  }
};

export const createFakeNotion = () => {
  const server = createFakeMcpServer({
    tools: fakeNotionTools,
    answerTool: answerNotionTool,
  });
  server.oauth.requireToken(true);
  server.oauth.sendAccountName(false);
  server.oauth.sendWorkspaceName(fakeNotionWorkspaceName);
  server.oauth.revokeAtTokenEndpoint(true);
  server.oauth.registerWithMethod("none");
  server.speakModernEra(true);
  return server;
};
