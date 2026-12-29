import { callMcpToolTool } from "../mcp/call-mcp-tool-tool.ts";
import { findMcpToolsTool } from "../mcp/find-mcp-tools-tool.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { readPageTool } from "../page-read/read-page-tool.ts";
import { searchWebTool } from "../web-search/search-web-tool.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import { onlyReadsOf } from "./only-reads.ts";
import { mcpServicesOf } from "./run-services.ts";
import type { ToolDeclaration, ToolRun } from "./tool-declaration.ts";

const serviceCallOf = (run: ToolRun) =>
  callMcpToolTool(
    mcpServicesOf(run),
    run.eventId,
    run.facts.owner.includes("in the chat") ? "MainConversation" : "SideSession"
  );

export const serviceTools: readonly ToolDeclaration[] = [
  {
    name: findMcpToolsToolName,
    facts: { reads: ["connected services"], changes: [] },
    offerable: true,
    make: (run) => findMcpToolsTool(mcpServicesOf(run), run.eventId),
  },
  {
    name: callMcpToolToolName,
    facts: {
      reads: ["connected services"],
      changes: ["connected services"],
    },
    offerable: true,
    make: serviceCallOf,
  },
  {
    name: callMcpToolToolName,
    facts: { reads: ["connected services"], changes: [] },
    make: (run) => onlyReadsOf(serviceCallOf(run)),
  },
];

export const webTools: readonly ToolDeclaration[] = [
  {
    name: searchWebToolName,
    facts: { reads: ["web pages"], changes: [] },
    offerable: true,
    leftOutWhen: "web search is off",
    make: ({ services: { webSearch, ...services }, eventId }) =>
      webSearch.isOn
        ? searchWebTool({ ...services, webSearch }, eventId)
        : undefined,
  },
  {
    name: readPageToolName,
    facts: { reads: ["web pages"], changes: [] },
    offerable: true,
    make: ({ services, eventId, facts }) =>
      readPageTool(
        services,
        eventId,
        facts.changes.includes("Proposals") ? "AskOwner" : "Deny"
      ),
  },
];
