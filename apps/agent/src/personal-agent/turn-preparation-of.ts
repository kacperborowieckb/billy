import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { withWorkLog } from "../work-log/work-log-run.ts";
import type { ModelTurnKind } from "./model-turn-kind.ts";
import { openProposalsSection } from "./open-approvals-section.ts";
import { unpreparedTurn } from "./turn-preparation.ts";
import type { TurnPreparation } from "./turn-preparation.ts";

const withOpenProposals = Effect.fnUntraced(function* withOpenProposals(
  preparation: TurnPreparation
) {
  const openProposals = yield* openProposalsSection;
  return {
    ...preparation,
    situation: [...preparation.situation, ...openProposals.situation],
    carriedSituation: [
      ...(preparation.carriedSituation ?? []),
      ...openProposals.carriedSituation,
    ],
    listsUntrustedPendingApproval:
      preparation.listsUntrustedPendingApproval === true ||
      openProposals.listsUntrustedPendingApproval,
    listsFileTextPendingApproval:
      preparation.listsFileTextPendingApproval === true ||
      openProposals.listsFileTextPendingApproval,
  } satisfies TurnPreparation;
});

export const preparationOf = Effect.fnUntraced(function* preparationOf<
  Failure,
  Requirements,
>(
  { prepare, approvals, workLogRun }: ModelTurnKind<Failure, Requirements>,
  behavior: BehaviorConfig
) {
  const prepared = prepare === undefined ? unpreparedTurn : yield* prepare;
  const preparation =
    workLogRun === undefined
      ? prepared
      : yield* withWorkLog(prepared, workLogRun, behavior);
  return approvals?._tag === "Propose"
    ? yield* withOpenProposals(preparation)
    : preparation;
});
