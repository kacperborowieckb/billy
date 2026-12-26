import { channelChats } from "../channels/channel-chats.ts";
import { fileObjectPrefix } from "../file/file-object-key.ts";
import {
  bindingEntry,
  exportNone,
  exportObjects,
  externalEntry,
  globalBecause,
  keepBecause,
  noOwnerContent,
  ownerContent,
  perOwnerObject,
  r2PrefixEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const objectEntries: readonly StorageEntry[] = [
  r2PrefixEntry("FILES", fileObjectPrefix, {
    scope: { kind: "key-prefix" },
    content: ownerContent("object body"),
    forget: { treatment: "delete", findBy: [] },
    export: exportObjects,
  }),
];

export const bindingEntries: readonly StorageEntry[] = [
  bindingEntry("PERSONAL_AGENT", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "The Durable Object class. Its tables and key prefixes have their own entries"
    ),
    forget: keepBecause("Its tables and key prefixes have their own entries"),
    export: exportNone("Its tables and key prefixes have their own entries"),
  }),
  bindingEntry("MCP_HUB", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "The Durable Object class. Its key prefixes have their own entries"
    ),
    forget: keepBecause("Its key prefixes have their own entries"),
    export: exportNone("Its key prefixes have their own entries"),
  }),
  bindingEntry("OWNER_COMPUTER", {
    scope: perOwnerObject,
    content: ownerContent("browser profile of the running session"),
    forget: {
      treatment: "delete",
      findBy: [],
      reason:
        "The object of an Owner stores no row and no key. The object chrome-snapshot-keeper stores only the id of a machine snapshot with no Owner data. Code destroys the machine with its disk at the end of each session, at each Forget, and at the end of the account",
    },
    export: exportNone("Nothing stays after a session"),
  }),
  bindingEntry("DIRECTORY", {
    scope: globalBecause("One database for all Owners"),
    content: noOwnerContent("The database. Its tables have their own entries"),
    forget: keepBecause("Its tables have their own entries"),
    export: exportNone("Its tables have their own entries"),
  }),
  bindingEntry("FILES", {
    scope: { kind: "key-prefix" },
    content: noOwnerContent("The bucket. Its prefixes have their own entries"),
    forget: keepBecause("Its prefixes have their own entries"),
    export: exportNone("Its prefixes have their own entries"),
  }),
  bindingEntry("BACKGROUND_JOBS", {
    scope: globalBecause(
      "One Workflow for all Owners. Each instance runs one job of one Owner until the job waits or ends. The job row in the Personal Agent names the instance that works and counts the earlier ones"
    ),
    content: ownerContent("instance params", "step results"),
    forget: {
      treatment: "delete",
      findBy: [],
      reason:
        "Code deletes each instance of a job when the job ends, and the Forget step of the job rows deletes it at a Forget",
    },
    export: exportNone(
      "Working state of a Background Job. The Owner gets its result as a message"
    ),
  }),
  bindingEntry("PAIRING_RATE_LIMIT", {
    scope: globalBecause(
      "One rate limit for all pairing attempts and answers to claim and invite links"
    ),
    content: noOwnerContent(
      "Counters for an IP address, a code hash, an Owner Id, or a Telegram user id that Cloudflare keeps for 60 seconds"
    ),
    forget: keepBecause("A counter ends after 60 seconds"),
    export: exportNone("Cloudflare has no read path for the counters"),
  }),
  bindingEntry("DEVICE_SOCKET_RATE_LIMIT", {
    scope: globalBecause("One rate limit for all Device socket connects"),
    content: noOwnerContent(
      "Counters for an IP address or a Device id that Cloudflare keeps for 60 seconds"
    ),
    forget: keepBecause("A counter ends after 60 seconds"),
    export: exportNone("Cloudflare has no read path for the counters"),
  }),
  bindingEntry("AI", {
    scope: globalBecause("A service call that keeps no data of Billy"),
    content: noOwnerContent(
      "Web search through the Workers AI binding. Billy keeps nothing in it"
    ),
    forget: keepBecause(
      "The provider keeps its own logs. The Operator checklist records the setting"
    ),
    export: exportNone("The provider keeps its own logs"),
  }),
  bindingEntry("BROWSER", {
    scope: globalBecause("A service call that keeps no data of Billy"),
    content: noOwnerContent(
      "Page reads and the Browser Engine browser-run through the Browser Run binding. Billy keeps nothing in it"
    ),
    forget: keepBecause(
      "Browser Run and the servers of the pages keep their own logs"
    ),
    export: exportNone("Browser Run keeps its own logs"),
  }),
  bindingEntry("SCRIPT_LOADER", {
    scope: globalBecause(
      "A Worker Loader that keeps no data of Billy after a Script run"
    ),
    content: noOwnerContent(
      "A Script runs once in a Dynamic Worker isolate with no network. It reads frozen rows through the SourceSnapshot read binding, which ends with the run. The Trace of the Turn keeps the Script, the row ids, and the snapshot hash"
    ),
    forget: keepBecause(
      "The isolate and the read binding keep no state after the run"
    ),
    export: exportNone(
      "The isolate and the read binding keep no state after the run"
    ),
  }),
  bindingEntry("OPERATOR_METRICS", {
    scope: globalBecause("One dataset for all Owners"),
    content: noOwnerContent(
      "Owner ids, Event ids, codes, counts, and times, never message text"
    ),
    forget: keepBecause(
      "Analytics Engine keeps data points for the retention period and has no delete call. The points hold no Owner text"
    ),
    export: exportNone("Analytics Engine has no read path for an Owner"),
  }),
];

const outsideBilly = (reason: string) => ({
  scope: globalBecause("Billy cannot reach this store"),
  content: noOwnerContent(reason),
  forget: keepBecause(reason),
  export: exportNone(reason),
});

export const externalEntries: readonly StorageEntry[] = [
  ...channelChats.map(({ store, keepReason }) =>
    externalEntry(store, outsideBilly(keepReason))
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
  externalEntry(
    "page-host-logs",
    outsideBilly(
      "Logs of the servers of the pages that Billy read stay. Billy cannot reach them"
    )
  ),
];
