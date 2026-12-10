import { callMcpToolTool } from "../mcp/call-mcp-tool-tool.ts";
import { findMcpToolsTool } from "../mcp/find-mcp-tools-tool.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import { mcpToolServicesOf } from "./mcp-tool-services-of.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";

export const sideSessionMcpTools = (
  eventId: string,
  toolServices: OwnerMessageToolServices
) => {
  const services = mcpToolServicesOf(toolServices);
  return {
    [findMcpToolsToolName]: findMcpToolsTool(services, eventId),
    [callMcpToolToolName]: callMcpToolTool(services, eventId, "SideSession"),
  };
};
