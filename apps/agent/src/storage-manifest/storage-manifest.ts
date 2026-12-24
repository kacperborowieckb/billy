import { billyPageTables } from "./billy-page-tables.ts";
import { directoryTables } from "./directory-tables.ts";
import { goalPlanTables } from "./goal-plan-tables.ts";
import { keyPrefixEntries } from "./key-prefix-entries.ts";
import { mcpHubTables } from "./mcp-hub-tables.ts";
import { nightReviewTables } from "./night-review-tables.ts";
import {
  bindingEntries,
  externalEntries,
  objectEntries,
} from "./other-stores.ts";
import { personalAgentTables } from "./personal-agent-tables.ts";
import { reminderCheckTables } from "./reminder-check-tables.ts";
import type { StorageEntry } from "./storage-entry.ts";
import { storedScriptTables } from "./stored-script-tables.ts";
import { triggerTables } from "./trigger-tables.ts";

export const storageManifest: readonly StorageEntry[] = [
  ...personalAgentTables,
  ...triggerTables,
  ...storedScriptTables,
  ...billyPageTables,
  ...nightReviewTables,
  ...goalPlanTables,
  ...reminderCheckTables,
  ...mcpHubTables,
  ...directoryTables,
  ...keyPrefixEntries,
  ...objectEntries,
  ...bindingEntries,
  ...externalEntries,
];
