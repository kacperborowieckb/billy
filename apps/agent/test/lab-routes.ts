import { env } from "cloudflare:test";

import type { LabRunList, OpenedLabRun } from "../src/lab/lab-run-schema.ts";
import { sendToEdge } from "./telegram-requests.ts";

export const labRequest = (
  path: "runs" | "run",
  query: Readonly<Record<string, string>>,
  token: string | null = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request(
      `https://agent.test/operator/lab/${path}?${new URLSearchParams(query)}`,
      { headers: token === null ? {} : { Authorization: `Bearer ${token}` } }
    )
  );

const readAnswer = async <Answer>(response: Response) => {
  if (response.status !== 200) {
    throw new Error(`The Lab route answered ${response.status}`);
  }
  return await response.json<Answer>();
};

export const labRunsOf = async (ownerId: string) => {
  const { runs } = await readAnswer<LabRunList>(
    await labRequest("runs", { ownerId })
  );
  return runs;
};

export const openLabRun = async (ownerId: string, run: string) =>
  readAnswer<OpenedLabRun>(await labRequest("run", { ownerId, run }));
