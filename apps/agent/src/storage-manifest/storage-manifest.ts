import { directoryTables } from "./directory-tables.ts";
import { keyPrefixEntries } from "./key-prefix-entries.ts";
import { mcpHubTables } from "./mcp-hub-tables.ts";
import {
  bindingEntries,
  externalEntries,
  objectEntries,
} from "./other-stores.ts";
import { personalAgentTables } from "./personal-agent-tables.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const storageManifest: readonly StorageEntry[] = [
  ...personalAgentTables,
  ...mcpHubTables,
  ...directoryTables,
  ...keyPrefixEntries,
  ...objectEntries,
  ...bindingEntries,
  ...externalEntries,
];
