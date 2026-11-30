import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";

export const fakeProposalPrefix = "propose page: ";

export const fakeProposalMessage = (
  prompt: string,
  toolResult: string | undefined
) => {
  const title = prompt.slice(fakeProposalPrefix.length);
  return toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-proposal-1",
            type: "function",
            function: {
              name: "call_mcp_tool",
              arguments: JSON.stringify({
                connection: testMcpCatalogId,
                tool: "create_page",
                arguments: { title },
              }),
            },
          },
        ],
      }
    : {
        role: "assistant",
        content: `I can create the page ${title}, tap Approve.`,
      };
};
