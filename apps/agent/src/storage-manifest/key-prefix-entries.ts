import { hubKeyPrefixes } from "../mcp/hub-key-prefixes.ts";
import { personalAgentKeyPrefixes } from "../personal-agent/personal-agent-key-prefixes.ts";
import {
  exportNone,
  keepBecause,
  keyPrefixEntry,
  noOwnerContent,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const agentsLibraryKeyPrefix = "cf_agents:";

const agentsLibraryKeys = (durableObject: "personal-agent" | "mcp-hub") =>
  keyPrefixEntry(durableObject, agentsLibraryKeyPrefix, {
    scope: { kind: "key-prefix" },
    content: noOwnerContent("Schema versions that the agents library writes"),
    forget: keepBecause("Schema versions only, with no Owner content"),
    export: exportNone("Schema versions only, with no Owner content"),
  });

const hubKeys = (
  prefix: string,
  content: string,
  forgetReason: string
): StorageEntry =>
  keyPrefixEntry("mcp-hub", prefix, {
    scope: { kind: "key-prefix" },
    content: noOwnerContent(content),
    forget: keepBecause(forgetReason),
    export: exportNone("A credential or a working record of a Connection"),
  });

const removedByDisconnect =
  "A Forget does not remove credentials. Disconnecting the Connection removes them";

const workingRecord =
  "A working record that expires or ends with the Connection. It holds no Owner content";

export const keyPrefixEntries: readonly StorageEntry[] = [
  agentsLibraryKeys("personal-agent"),
  agentsLibraryKeys("mcp-hub"),
  keyPrefixEntry("personal-agent", personalAgentKeyPrefixes.access, {
    scope: { kind: "key-prefix" },
    content: noOwnerContent("The time when the access of the Owner ended"),
    forget: keepBecause(
      "It keeps a removed Owner silent. Forget-me for the account deletes the whole storage"
    ),
    export: exportNone("Working state of a removal"),
  }),
  hubKeys(
    hubKeyPrefixes.pendingOAuth,
    "A pending sign-in with a sealed verifier and sealed client secret",
    workingRecord
  ),
  hubKeys(
    hubKeyPrefixes.usedProof,
    "The expiry time of a used sign-in proof",
    workingRecord
  ),
  hubKeys(
    hubKeyPrefixes.settledOAuth,
    "The outcome of a finished sign-in: catalog id, issuer, and a time",
    workingRecord
  ),
  hubKeys(
    hubKeyPrefixes.connection,
    "The state code of one Connection",
    workingRecord
  ),
  hubKeys(
    hubKeyPrefixes.lastError,
    "The last error of a Connection as codes and a time",
    workingRecord
  ),
  hubKeys(
    hubKeyPrefixes.latestExchange,
    "The newest sign-in exchange of a Connection",
    workingRecord
  ),
  hubKeys(
    hubKeyPrefixes.removalMarker,
    "A marker that a Connection is being removed",
    workingRecord
  ),
  hubKeys(
    hubKeyPrefixes.sdkServers,
    "Ids of the client sessions of a Connection",
    workingRecord
  ),
  hubKeys(
    hubKeyPrefixes.tokens,
    "Sealed access and refresh tokens of a Connection",
    removedByDisconnect
  ),
  hubKeys(
    hubKeyPrefixes.client,
    "A sealed OAuth client record of a Connection",
    removedByDisconnect
  ),
  hubKeys(
    hubKeyPrefixes.apiKey,
    "A sealed API key of a Connection",
    removedByDisconnect
  ),
];
