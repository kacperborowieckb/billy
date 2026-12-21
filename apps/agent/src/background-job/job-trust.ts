import { mergedSourceConnections } from "../approval/source-connections.ts";
import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";

export interface JobTrust {
  readonly trustLevel: TrustLevel;
  readonly sourceConnections: readonly string[];
  readonly ownAccountsRead: readonly string[];
  readonly gotUntrustedFileText: boolean;
}

export const raisedTrust = (stored: JobTrust, read: JobTrust): JobTrust => ({
  trustLevel: leastTrusted([stored.trustLevel, read.trustLevel]),
  sourceConnections: mergedSourceConnections([
    stored.sourceConnections,
    read.sourceConnections,
  ]),
  ownAccountsRead: mergedSourceConnections([
    stored.ownAccountsRead,
    read.ownAccountsRead,
  ]),
  gotUntrustedFileText:
    stored.gotUntrustedFileText || read.gotUntrustedFileText,
});
