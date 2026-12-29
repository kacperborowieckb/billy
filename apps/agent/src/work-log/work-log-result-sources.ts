import { Option } from "effect";

import type { ResultSources } from "../approval/result-sources.ts";
import { sourcesOfWorkLogOutput } from "./work-log-output.ts";
import { workLogOperationKey } from "./work-log-tool-names.ts";

const workLogResultSourcesOf = (callKey: string): ResultSources => ({
  callKey,
  sourcesOf: (_input, output) =>
    Option.match(sourcesOfWorkLogOutput(output), {
      onNone: () => [],
      onSome: ({ sourceConnections }) => sourceConnections,
    }),
  ownAccountsOf: (_input, output) =>
    Option.match(sourcesOfWorkLogOutput(output), {
      onNone: () => [],
      onSome: ({ ownAccountsRead }) => ownAccountsRead,
    }),
});

export const workLogResultSources: readonly ResultSources[] = [
  workLogResultSourcesOf(workLogOperationKey("list")),
  workLogResultSourcesOf(workLogOperationKey("read")),
];
