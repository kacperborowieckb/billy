import type { ModelMessage } from "ai";

import { mergedSourceConnections } from "../approval/source-connections.ts";
import type { TurnTrust, TurnTrustSource } from "../approval/turn-trust.ts";
import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";

export interface JobTrust {
  readonly trustLevel: TrustLevel;
  readonly sourceConnections: readonly string[];
  readonly ownAccountsRead: readonly string[];
  readonly gotUntrustedFileText: boolean;
  readonly mayHoldPrivateText: boolean;
  readonly knowsPrivateText: boolean;
}

export const jobTrustOf = (trust: TurnTrust): JobTrust => ({
  trustLevel: trust.current(),
  sourceConnections: trust.sourceConnections(),
  ownAccountsRead: trust.ownAccountsRead(),
  gotUntrustedFileText: trust.gotUntrustedFileText(),
  mayHoldPrivateText: trust.mayHoldPrivateText(),
  knowsPrivateText: trust.knowsPrivateText(),
});

export const jobTurnTrustSourceOf = (
  { trustLevel, sourceConnections, ...trust }: JobTrust,
  {
    ownerContext,
    jobContext,
  }: { readonly ownerContext: ModelMessage; readonly jobContext: ModelMessage }
): TurnTrustSource => ({
  ...trust,
  trustLevel,
  historyTrustLevel: trustLevel,
  requestSourceConnections: sourceConnections,
  inputs: [jobContext],
  ownerContext,
  turnContext: "",
});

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
  mayHoldPrivateText: stored.mayHoldPrivateText || read.mayHoldPrivateText,
  knowsPrivateText: stored.knowsPrivateText || read.knowsPrivateText,
});
