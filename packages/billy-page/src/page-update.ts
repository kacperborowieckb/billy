export interface PageUpdateState {
  readonly status: "ready" | "running";
  readonly problem?: string;
}

const runningUpdateText =
  "Billy is looking again. This result stays until the new one is ready.";

export const updateNotStarted: PageUpdateState = {
  status: "ready",
  problem: "The Update did not start. Try again later.",
};

export const wordsOfUpdate = ({ status, problem = "" }: PageUpdateState) =>
  status === "running" ? runningUpdateText : problem;
