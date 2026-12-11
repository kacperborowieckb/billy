import { isMcpCatalogToolName } from "./mcp-catalog.ts";

const maxLoggedNames = 120;

export const loggedToolNameOf = (name: string) =>
  isMcpCatalogToolName(name) ? name : "unloggable_name";

export const loggedToolNamesOf = (names: readonly string[]) =>
  names.slice(0, maxLoggedNames).map(loggedToolNameOf);
