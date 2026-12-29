import { Config, Effect } from "effect";

export const keyVariable = "BROWSER_TRIAL_KEY";

export interface TrialWorker {
  readonly workerUrl: string;
  readonly token: string;
}

export const deployedWorker = (workerUrl: string) =>
  Effect.map(Config.String(keyVariable), (token): TrialWorker => ({
    workerUrl,
    token,
  }));
