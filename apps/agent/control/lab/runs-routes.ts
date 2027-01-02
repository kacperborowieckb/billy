import { Effect } from "effect";

import { operatorGet } from "../operator-request.ts";
import { feedbackOfOwners } from "./feedback-of-owners.ts";
import type { LabInstance, LabRoutes } from "./lab-route.ts";

const readFromInstance = async (
  { workerUrl, token, ownerId }: LabInstance,
  path: string,
  query: Readonly<Record<string, string>>
) => {
  const response = await Effect.runPromise(
    operatorGet({ workerUrl, path, token, query: { ownerId, ...query } })
  );
  const isJson = response.headers
    .get("Content-Type")
    ?.includes("application/json");
  return {
    status: response.status,
    json:
      isJson === true
        ? await response.text()
        : JSON.stringify({
            error: `The Worker answered ${response.status}. An Instance from before Billy Lab has no routes for it.`,
          }),
  };
};

export const runsRoutes: LabRoutes = {
  "GET /api/runs": (instance, query) => {
    const until = query.get("until");
    return readFromInstance(
      instance,
      "/operator/lab/runs",
      until === null ? {} : { until }
    );
  },
  "GET /api/run": (instance, query) =>
    readFromInstance(
      { ...instance, ownerId: query.get("owner") ?? instance.ownerId },
      "/operator/lab/run",
      { run: query.get("run") ?? "" }
    ),
  "GET /api/feedback": (instance) =>
    Effect.runPromise(
      feedbackOfOwners(instance).pipe(
        Effect.match({
          onFailure: ({ message }) => ({
            status: 502,
            json: JSON.stringify({ error: message }),
          }),
          onSuccess: (feedback) => ({
            status: 200,
            json: JSON.stringify({ feedback }),
          }),
        })
      )
    ),
};

export const closedRunsRoutes = (reason: string): LabRoutes => {
  const closed = () =>
    Promise.resolve({ status: 503, json: JSON.stringify({ error: reason }) });
  return {
    "GET /api/runs": closed,
    "GET /api/run": closed,
    "GET /api/feedback": closed,
  };
};
