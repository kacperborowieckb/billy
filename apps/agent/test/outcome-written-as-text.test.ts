import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { Conversation } from "../src/personal-agent/conversation.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import {
  silenceAfterChangeMessage,
  staySilentToolName,
} from "../src/personal-agent/stay-silent-tool.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const replyTraceOf = async (ownerId: string) => {
  const traces = await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      TurnTraces.pipe(Effect.flatMap((turnTraces) => turnTraces.readReplies))
    )
  );
  return traces[0]?.trace;
};

const historyOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Conversation.pipe(Effect.flatMap((conversation) => conversation.history))
    )
  );

const ownerSays = async (telegramUserId: number, text: string) => {
  const ownerId = await addOwner(telegramUserId);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text, messageId: 77 })
  );
  return vi.waitFor(
    async () => {
      const trace = await replyTraceOf(ownerId);
      if (trace === undefined) {
        throw new Error("The Turn has no Trace yet");
      }
      return { ownerId, trace };
    },
    { timeout: 10_000 }
  );
};

beforeEach(() => {
  resetFakes();
});

describe("An outcome tool that the model writes as text", () => {
  it.each([
    { said: "react", emoji: "👍", telegramUserId: 6301 },
    { said: "`react`", emoji: "👍", telegramUserId: 6302 },
    { said: "react 🔥", emoji: "🔥", telegramUserId: 6303 },
  ])(
    "gives the reaction $emoji for the text $said, and sends no text",
    async ({ said, emoji, telegramUserId }) => {
      scriptModel([{ say: said }]);

      const { ownerId, trace } = await ownerSays(telegramUserId, "good");

      await vi.waitFor(() =>
        expect(fakeTelegram.reactions).toMatchObject([
          { chatId: telegramUserId, messageId: 77, emoji },
        ])
      );
      expect(fakeTelegram.sent).toEqual([]);
      expect(fakeModel.doGenerateCalls).toHaveLength(1);
      expect(trace.outcome).toEqual({ kind: "reaction", emoji });
      const history = await vi.waitFor(async () => {
        const messages = await historyOf(ownerId);
        expect(messages.map(({ role }) => role)).toEqual([
          "user",
          "assistant",
          "tool",
        ]);
        return messages;
      });
      expect(history[1]?.content).toMatchObject([
        { type: "tool-call", toolName: reactToolName, input: { emoji } },
      ]);
    }
  );

  it("stays silent for the text stay_silent", async () => {
    scriptModel([{ say: staySilentToolName }]);

    const { trace } = await ownerSays(6304, "👍");

    expect(trace.outcome).toEqual({ kind: "silent" });
    expect(fakeTelegram.sent).toEqual([]);
    expect(fakeTelegram.reactions).toEqual([]);
  });

  it("is refused like the tool call, and the model answers with text", async () => {
    scriptModel([
      { callTool: captureNoteToolName, input: { text: "buy milk" } },
      { say: staySilentToolName },
      { say: "I kept a Note to buy milk." },
    ]);

    const { trace } = await ownerSays(6305, "buy milk");

    await vi.waitFor(() =>
      expect(fakeTelegram.sent.map(({ body }) => body.text)).toEqual([
        "I kept a Note to buy milk.",
      ])
    );
    expect(trace.refusedOutcomeTools).toEqual([staySilentToolName]);
    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      silenceAfterChangeMessage
    );
  });

  it.each([
    { said: "React", telegramUserId: 6306 },
    { said: "They react to light.", telegramUserId: 6307 },
  ])("sends the reply $said as text", async ({ said, telegramUserId }) => {
    scriptModel([{ say: said }]);

    await ownerSays(telegramUserId, "which library is it?");

    await vi.waitFor(() =>
      expect(fakeTelegram.sent.map(({ body }) => body.text)).toEqual([said])
    );
    expect(fakeTelegram.reactions).toEqual([]);
  });
});
