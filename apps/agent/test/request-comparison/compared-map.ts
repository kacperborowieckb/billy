import { env, runInDurableObject } from "cloudflare:test";

import type { LabMapCall, LabMapTask } from "../../src/lab/lab-map-values.ts";
import type { LabMapState } from "../../src/lab/lab-map.ts";
import { OwnerIdSchema } from "../../src/owner-id.ts";
import { personalAgentFor } from "../../src/personal-agent/personal-agent.ts";
import { modelTasks } from "../../src/personal-agent/storage-values.ts";
import { fakeModelRoute } from "../fakes.ts";
import { shippedMapState } from "../shipped-map-state.ts";
import { bytesWhenSentAgain } from "./request-bytes.ts";
import type { SentRequest } from "./request-comparison.ts";

const anyMessage = { role: "user" as const, content: "hello" };

export const mapStateOfTests = async (): Promise<LabMapState> =>
  runInDurableObject(
    await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make("owner-of-the-map")
    ),
    (instance) => ({
      ...shippedMapState,
      behavior: instance["behavior"],
      replyTools: {
        tools: instance["turnTools"],
        shapeOwnerTools: instance["shapeOwnerTools"],
      },
      mcpCatalog: instance["mcpCatalog"],
      tasksWithToolReferences: new Set(
        fakeModelRoute.supportsToolReferences ? modelTasks : []
      ),
    })
  );

const textOf = (
  task: string,
  {
    system,
    tool_definitions,
  }: Pick<SentRequest["bytes"], "system" | "tool_definitions">
) => JSON.stringify([task, system, tool_definitions]);

const textOfCall = async (task: string, { system, tools }: LabMapCall) =>
  textOf(
    task,
    await bytesWhenSentAgain({
      system,
      toolDefinitions: tools.map(({ definition }) => definition),
      messages: [anyMessage],
    })
  );

export const comparisonWithMap = async (
  tasks: readonly LabMapTask[],
  sent: readonly SentRequest[]
) => {
  const calls = await Promise.all(
    tasks.flatMap(({ task, calls: ofTask }) =>
      ofTask.map(async (call) => ({
        name: call.name,
        text: await textOfCall(task, call),
      }))
    )
  );
  const textsInMap = new Set(calls.map(({ text }) => text));
  const sentTexts = new Set(sent.map(({ task, bytes }) => textOf(task, bytes)));
  return {
    sentButNotInMap: sent
      .filter(({ task, bytes }) => !textsInMap.has(textOf(task, bytes)))
      .map(({ kind, step }) => `${kind}, ${step} step`),
    equalKinds: calls
      .filter(({ text }) => sentTexts.has(text))
      .map(({ name }) => name),
    kindsNotSent: calls
      .filter(({ text }) => !sentTexts.has(text))
      .map(({ name }) => name),
  };
};
