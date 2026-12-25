import { Effect } from "effect";

import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { billyPagesToolName } from "./billy-page-values.ts";
import { pageFactsText } from "./page-facts.ts";
import type { PageFactsServices } from "./page-facts.ts";

interface RunOfFacts {
  readonly eventId: string;
  readonly isJob: boolean;
}

export const factsOfRun = (
  services: PageFactsServices,
  { eventId, isJob }: RunOfFacts
) => {
  let given = false;
  const factsFor = (request: string, { nestedCalls, toolCallId }: WorkCall) =>
    pageFactsText(services, request, eventId).pipe(
      Effect.tap((facts) =>
        Effect.sync(() => {
          given = true;
          nestedCalls?.readResult({
            toolCallId,
            toolName: billyPagesToolName,
            input: {},
            output: { facts },
          });
        })
      )
    );
  const factsNotGivenYet = (workCall: WorkCall) => (request: string) =>
    Effect.suspend(() =>
      given || isJob ? Effect.succeed("") : factsFor(request, workCall)
    ).pipe(
      Effect.catch(() =>
        Effect.logWarning("page facts not read").pipe(Effect.as(""))
      )
    );
  return { factsFor, factsNotGivenYet };
};
