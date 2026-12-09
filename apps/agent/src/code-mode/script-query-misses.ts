import type { QueryMissKind } from "../routine/query-miss-kinds.ts";
import type { QueryMiss } from "../routine/routine-metrics.ts";
import type { NoData, NoDataKind } from "./no-data.ts";

export const noDataMissKindOf = (kind: NoDataKind): QueryMissKind =>
  `no_data_${kind}`;

const onlyTrackerIdOf = (trackerIds: Iterable<string>) => {
  const unique = new Set(trackerIds);
  return unique.size === 1 ? [...unique][0] : undefined;
};

export const refusalMissOf = (missId: string, noData: NoData): QueryMiss => ({
  missId,
  kind: noDataMissKindOf(noData.kind),
  trackerId: onlyTrackerIdOf(noData.trackerIds),
});

export interface ScriptAnswers {
  readonly answeredWith: (declaredTrackerIds: readonly string[]) => QueryMiss;
}

export const makeScriptAnswers = (missId: string): ScriptAnswers => {
  const declared = new Set<string>();
  return {
    answeredWith: (declaredTrackerIds) => {
      for (const trackerId of declaredTrackerIds) {
        declared.add(trackerId);
      }
      return {
        missId,
        kind: "answered_by_script",
        trackerId: onlyTrackerIdOf(declared),
      };
    },
  };
};
