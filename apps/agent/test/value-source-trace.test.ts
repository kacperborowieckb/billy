import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TraceSkeletonSchema } from "../src/edge/operator-contract.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { updateNoteToolName } from "../src/notes/update-note-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const title = "Trip to Gdańsk";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const repliesOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      TurnTraces.pipe(Effect.flatMap((traces) => traces.readReplies))
    )
  );

const noteIdsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ note_id: string }>("SELECT note_id FROM notes")
      .toArray()
      .map((row) => row.note_id)
  );

const say = async (fromUserId: number, text: string, replies: number) => {
  await telegramWebhook(textUpdate({ fromUserId, text }));
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(replies), {
    timeout: 10_000,
  });
};

const callsOf = async (ownerId: string, turn: number) => {
  const traces = await repliesOf(ownerId);
  const stored = traces[turn];
  return {
    sequence: stored?.sequence ?? 0,
    calls: stored?.trace.steps.flatMap((step) => step.toolCalls) ?? [],
  };
};

beforeEach(() => {
  resetFakes();
});

describe("The value source in the Trace", () => {
  it("says where each deciding value of a call came from", async () => {
    const ownerId = await addOwner(8801);
    scriptModel([
      { callTool: captureNoteToolName, input: { text: title } },
      { say: "Kept" },
    ]);
    await say(8801, title, 1);
    const [noteId] = await noteIdsOf(ownerId);
    scriptModel([
      {
        callTool: updateNoteToolName,
        input: { noteId, text: "the train is at 8:15" },
      },
      { say: "Done" },
    ]);
    await say(8801, `Fix my note ${title}: the train is at 8:15`, 2);
    const expected = [
      { argument: "noteId", role: "Target", source: "OwnerWords" },
      { argument: "text", role: "Text", source: "OwnerWords" },
    ];

    const { sequence, calls } = await callsOf(ownerId, 1);
    expect(calls.map((call) => call.valueSources)).toEqual([expected]);

    const response = await sendToEdge(
      new Request(
        `https://agent.test/operator/traces?ownerId=${ownerId}&trace=${sequence}`,
        { headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}` } }
      )
    );
    const skeleton = Schema.decodeUnknownSync(TraceSkeletonSchema)(
      await response.json()
    );
    expect(
      skeleton.steps?.flatMap((step) =>
        step.toolCalls.map((call) => call.valueSources)
      )
    ).toEqual([expected]);
  });

  it("marks a value that is not in the Owner words as Outside", async () => {
    const ownerId = await addOwner(8802);
    scriptModel([
      { callTool: captureNoteToolName, input: { text: title } },
      { say: "Kept" },
    ]);
    await say(8802, title, 1);
    const [noteId] = await noteIdsOf(ownerId);
    scriptModel([
      {
        callTool: updateNoteToolName,
        input: { noteId, text: "the bus is at 9:00" },
      },
      { say: "Done" },
    ]);
    await say(8802, "add the time", 2);

    const { calls } = await callsOf(ownerId, 1);
    expect(calls.map((call) => call.valueSources)).toEqual([
      [
        { argument: "noteId", role: "Target", source: "Outside" },
        { argument: "text", role: "Text", source: "Outside" },
      ],
    ]);
  });
});
