import {
  bindingEntry,
  exportNone,
  externalEntry,
  globalBecause,
  keepBecause,
  noOwnerContent,
  perOwnerObject,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

const namedElsewhere = (reason: string): StorageEntry["export"] =>
  exportNone(reason);

export const bindingEntries: readonly StorageEntry[] = [
  bindingEntry("PERSONAL_AGENT", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "The Durable Object class. Its tables and key prefixes have their own entries"
    ),
    forget: keepBecause("Its tables and key prefixes have their own entries"),
    export: namedElsewhere(
      "Its tables and key prefixes have their own entries"
    ),
  }),
  bindingEntry("MCP_HUB", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "The Durable Object class. Its key prefixes have their own entries"
    ),
    forget: keepBecause("Its key prefixes have their own entries"),
    export: namedElsewhere("Its key prefixes have their own entries"),
  }),
  bindingEntry("DIRECTORY", {
    scope: globalBecause("One database for all Owners"),
    content: noOwnerContent("The database. Its tables have their own entries"),
    forget: keepBecause("Its tables have their own entries"),
    export: namedElsewhere("Its tables have their own entries"),
  }),
  bindingEntry("AI", {
    scope: globalBecause("A service call that keeps no data of Billy"),
    content: noOwnerContent(
      "Web search through the Workers AI binding. Billy keeps nothing in it"
    ),
    forget: keepBecause(
      "The provider keeps its own logs. The Operator checklist records the setting"
    ),
    export: namedElsewhere("The provider keeps its own logs"),
  }),
  bindingEntry("OPERATOR_METRICS", {
    scope: globalBecause("One dataset for all Owners"),
    content: noOwnerContent(
      "Owner ids, Event ids, codes, counts, and times, never message text"
    ),
    forget: keepBecause(
      "Analytics Engine keeps data points for the retention period and has no delete call. The points hold no Owner text"
    ),
    export: namedElsewhere("Analytics Engine has no read path for an Owner"),
  }),
];

const outsideBilly = (reason: string) => ({
  scope: globalBecause("Billy cannot reach this store"),
  content: noOwnerContent(reason),
  forget: keepBecause(reason),
  export: exportNone(reason),
});

export const externalEntries: readonly StorageEntry[] = [
  externalEntry(
    "telegram-chat",
    outsideBilly(
      "The messages in the Telegram chat stay. The bot cannot delete old messages for sure, and the Owner can delete them in Telegram"
    )
  ),
  externalEntry(
    "connection-servers",
    outsideBilly(
      "The data at a Connection stays. A removal there is a separate call through the gate"
    )
  ),
  externalEntry(
    "ai-gateway-and-model-provider-logs",
    outsideBilly(
      "Logs of the model route and the model provider stay. The log settings of AI Gateway belong to the Operator"
    )
  ),
  externalEntry(
    "worker-logs",
    outsideBilly(
      "Console logs of the Worker stay. Retention is a Cloudflare setting of the Operator"
    )
  ),
  externalEntry(
    "web-search-provider-logs",
    outsideBilly(
      "Logs of the search provider stay. The Operator checklist records the setting"
    )
  ),
];
