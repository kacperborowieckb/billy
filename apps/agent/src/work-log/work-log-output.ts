import { Option, Schema } from "effect";

import type { WorkLogPage } from "./work-log-text.ts";

export const OlderThan = Schema.Int.pipe(
  Schema.annotate({
    description:
      "Read only the entries before this one: the olderThan value of an earlier page.",
  })
);

const WorkLogSourcesSchema = Schema.Struct({
  sourceConnections: Schema.Array(Schema.String),
  ownAccountsRead: Schema.Array(Schema.String),
  mayHoldPrivateText: Schema.Boolean,
  knowsPrivateText: Schema.Boolean,
});

export const outputOfPage = ({ text, olderThan, trust }: WorkLogPage) => ({
  entries: text,
  sourceConnections: trust.sourceConnections,
  ownAccountsRead: trust.ownAccountsRead,
  mayHoldPrivateText: trust.mayHoldPrivateText,
  knowsPrivateText: trust.knowsPrivateText,
  ...(olderThan === undefined ? {} : { olderThan }),
});

export const sourcesOfWorkLogOutput =
  Schema.decodeUnknownOption(WorkLogSourcesSchema);

export const isWorkLogWithoutPrivateText = (output: unknown) =>
  Option.exists(
    sourcesOfWorkLogOutput(output),
    ({ mayHoldPrivateText }) => !mayHoldPrivateText
  );

export const isWorkLogFromPublicText = (output: unknown) =>
  Option.exists(
    sourcesOfWorkLogOutput(output),
    ({ knowsPrivateText }) => !knowsPrivateText
  );
