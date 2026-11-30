import { callMcpToolTool } from "../mcp/call-mcp-tool-tool.ts";
import { findMcpToolsTool } from "../mcp/find-mcp-tools-tool.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import type { OwnerMessageToolServices } from "./owner-message-tools.ts";

export const sideSessionMcpTools = (
  eventId: string,
  { mcp, journal, progress, redactor, behavior }: OwnerMessageToolServices
) => {
  const services = { ...mcp, journal, progress, redactor, behavior };
  return {
    [findMcpToolsToolName]: findMcpToolsTool(services, eventId),
    [callMcpToolToolName]: callMcpToolTool(services, eventId, "SideSession"),
  };
};
