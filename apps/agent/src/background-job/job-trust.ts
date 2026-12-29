import type { ModelMessage } from "ai";
import { Schema } from "effect";

import { mergedSourceConnections } from "../approval/source-connections.ts";
import { turnTrustGiven } from "../approval/turn-trust.ts";
import type { TurnTrust, TurnTrustSource } from "../approval/turn-trust.ts";
import { leastTrusted } from "../notes/note.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import { toolResultsOfReads } from "./approved-reads.ts";
import type { ApprovedRead } from "./approved-reads.ts";

export const JobTrustSchema = Schema.Struct({
  trustLevel: Schema.Literals(trustLevels),
  sourceConnections: Schema.Array(Schema.String),
  ownAccountsRead: Schema.Array(Schema.String),
  gotUntrustedFileText: Schema.Boolean,
  mayHoldPrivateText: Schema.Boolean,
  knowsPrivateText: Schema.Boolean,
});

export type JobTrust = typeof JobTrustSchema.Type;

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

export const jobTurnTrustOf = (
  source: TurnTrustSource,
  earlierSteps: readonly ModelMessage[],
  approvedReads: readonly ApprovedRead[]
): TurnTrust => {
  const trust = turnTrustGiven(source, earlierSteps);
  trust.readToolResults(toolResultsOfReads(approvedReads));
  return trust;
};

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
