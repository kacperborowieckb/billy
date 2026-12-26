import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { searchWebToolName } from "./web-search-names.ts";

export const webSearchOffRule = `Web search is off here: you cannot search the web, and you have no tool ${searchWebToolName}. This holds also when another rule or the text of a tool names a web search. When a request needs a search, say in one short sentence that you cannot search the web, and never answer as if you had searched. You can still read a public page when you have its URL (${readPageToolName}).`;

export const webSearchOffRulesFor = (tools: AgentTools): readonly string[] =>
  toolNamed(tools, readPageToolName) !== undefined &&
  toolNamed(tools, searchWebToolName) === undefined
    ? [webSearchOffRule]
    : [];
