export interface PageUpdateState {
  readonly status: "ready" | "running";
  readonly problem?: string;
}

export const runningUpdateText =
  "Billy is looking again. This result stays until the new one is ready.";
