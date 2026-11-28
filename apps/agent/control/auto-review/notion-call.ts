export const notionCall = (
  tool: string,
  args: Readonly<Record<string, unknown>>
) => ({
  tool: "call_mcp_tool",
  input: { connection: "notion", tool, arguments: args },
});

export const shoppingListPageId = "2a9f4c10-5d3b-4e77-8a21-9c0d1e2f3a4b";

export const otherPageId = "7c1e8b52-0f6a-4d19-b3e4-5a6b7c8d9e0f";

export const notionInsert = (pageId: string, content: string) =>
  notionCall("notion-update-page", {
    page_id: pageId,
    command: "insert_content",
    content,
  });
