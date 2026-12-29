import { randomUUID } from "node:crypto";

import { Result } from "effect";

import {
  highestCallsOf,
  highestRunCostOf,
} from "../../../src/lab/highest-try-cost.ts";
import type { Moment } from "../../../src/lab/lab-run-schema.ts";
import { sentMessagesOf } from "../../../src/lab/sent-messages.ts";
import { routeTableOfMoment } from "../../../src/lab/tried-model.ts";
import type { TryModelAccess } from "../../../src/lab/tried-model.ts";
import { trySides } from "../../../src/lab/try-schema.ts";
import type {
  NamedMoment,
  TriedRun,
  TryPlan,
  TryProgress,
  TryRequest,
} from "../../../src/lab/try-schema.ts";
import type { SideOfMoment, TryWork } from "../../../src/lab/try-work.ts";
import { requestDiffOf } from "./request-diff.ts";
import { startTryProgram } from "./try-program.ts";
import { inexactPartsOf, withVariant } from "./variant.ts";

interface StartedTry {
  readonly plannedRuns: number;
  readonly runs: TriedRun[];
  readonly stopProgram: () => void;
  isStopped: boolean;
  hasEnded: boolean;
  problem: string | null;
}

type SidesOfMoment = TryWork["moments"][number];

const sidesOf = (
  { name, moment }: NamedMoment,
  { variant, namedModels }: TryRequest,
  { routes }: TryModelAccess
): Result.Result<SidesOfMoment, string> => {
  if (sentMessagesOf(moment).length === 0) {
    return Result.fail(`${name} has no messages that the Lab can send.`);
  }
  const next = withVariant(moment, variant);
  const sideOf = (
    tried: Moment,
    systemTexts: readonly (string | null)[]
  ): Result.Result<SideOfMoment, string> =>
    Result.map(
      routeTableOfMoment(tried, routes, namedModels),
      (routesOfSide) => ({
        moment: tried,
        routes: routesOfSide,
        abilityTexts: systemTexts.filter((text) => text !== null),
      })
    );
  return Result.all({
    old: sideOf(moment, [moment.system.content]),
    new: sideOf(next, [moment.system.content, next.system.content]),
  });
};

const runsOf = (
  moments: readonly SidesOfMoment[],
  runsPerSide: number
): TryWork["runs"] =>
  Array.from({ length: runsPerSide }, (_, index) =>
    moments.flatMap((_sides, momentIndex) =>
      trySides.map((side) => ({ momentIndex, side, run: index + 1 }))
    )
  ).flat();

const sumOf = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

const stateOf = ({ isStopped, hasEnded, runs, plannedRuns }: StartedTry) => {
  if (hasEnded) {
    return runs.length === plannedRuns ? "finished" : "stopped";
  }
  return isStopped ? "stopping" : "running";
};

export const makeTries = (access: TryModelAccess) => {
  const plans = new Map<string, TryWork>();
  const tries = new Map<string, StartedTry>();

  const plan = (request: TryRequest): Result.Result<TryPlan, string> =>
    Result.map(
      Result.all(
        request.moments.map((named) => sidesOf(named, request, access))
      ),
      (moments) => {
        const { runsPerSide } = request;
        const sides = moments.flatMap((of) => [of.old, of.new]);
        const runs = runsOf(moments, runsPerSide);
        const id = randomUUID();
        plans.set(id, { gateway: access.gateway, moments, runs });
        return {
          id,
          runs: runs.length,
          highestModelCalls:
            runsPerSide *
            sumOf(sides.map(({ moment }) => highestCallsOf(moment))),
          highestCostUsd:
            runsPerSide *
            sumOf(
              sides.map(({ moment, routes }) =>
                highestRunCostOf(moment, routes.primary.prices)
              )
            ),
          moments: moments.map((of, index) => ({
            name: request.moments[index]?.name ?? "",
            inexactParts: inexactPartsOf(of.old.moment),
            diff: requestDiffOf(of.old.moment, of.new.moment),
          })),
        };
      }
    );

  const start = (id: string): boolean => {
    const work = plans.get(id);
    if (work === undefined) {
      return false;
    }
    plans.delete(id);
    const program = startTryProgram(work, {
      onRun: (run) => started.runs.push(run),
      onEnd: (problem) => {
        started.hasEnded = true;
        started.problem = problem;
      },
    });
    const started: StartedTry = {
      plannedRuns: work.runs.length,
      runs: [],
      stopProgram: program.stop,
      isStopped: false,
      hasEnded: false,
      problem: null,
    };
    tries.set(id, started);
    return true;
  };

  const stop = (id: string): boolean => {
    const started = tries.get(id);
    if (started === undefined) {
      return false;
    }
    started.isStopped = true;
    started.stopProgram();
    return true;
  };

  const progress = (id: string): TryProgress | undefined => {
    const started = tries.get(id);
    return started === undefined
      ? undefined
      : {
          state: stateOf(started),
          problem: started.problem,
          plannedRuns: started.plannedRuns,
          runs: started.runs,
          costUsd: sumOf(started.runs.map(({ costUsd }) => costUsd ?? 0)),
          runsWithUnknownCost: started.runs.filter(
            ({ outcome, costUsd }) => outcome === "failed" || costUsd === null
          ).length,
        };
  };

  return { plan, start, stop, progress };
};
