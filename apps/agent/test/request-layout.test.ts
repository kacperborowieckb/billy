import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import {
  ownerContextLabel,
  textAfterContextBlock,
  turnContextLabel,
} from "../src/personal-agent/context-labels.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import {
  contextBlockOf,
  fakeModel,
  fakeTelegram,
  lastUserTextOf,
  mainConversationRulePhrases,
  offeredChangeRulePhrase,
  sideSessionRulePhrases,
  resetFakes,
  scriptModel,
  systemTextOf,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

type ModelCall = (typeof fakeModel.doGenerateCalls)[number];

const ownerSays = async (userId: number, text: string, replies: number) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(replies), {
    timeout: 10_000,
  });
};

const lastCall = (): ModelCall => {
  const call = fakeModel.doGenerateCalls.at(-1);
  if (call === undefined) {
    throw new Error("No model call was made");
  }
  return call;
};

const messagesOf = (call: ModelCall) =>
  call.prompt.filter((message) => message.role !== "system");

const bytesOf = (value: unknown) => JSON.stringify(value);

const storedRowsOf = async (ownerId: string, table: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* storedRowsEffect() {
          const { database } = yield* AgentStorage;
          return yield* database.all<Record<string, unknown>>(
            sql.raw(`SELECT * FROM ${table}`)
          );
        })
      )
  );

beforeEach(() => {
  resetFakes();
});

describe("The request of an Owner message Turn", () => {
  it("starts with the bytes of the earlier Turn as it is stored, also after tool steps", async () => {
    await ownerInWarsaw(100_427);
    scriptModel([
      { callTool: notesToolName, input: { op: "add", text: "Buy milk" } },
      { say: "Kept." },
    ]);
    await ownerSays(100_427, "keep: buy milk", 1);
    const earlierTurn = lastCall();

    await ownerSays(100_427, "thanks", 2);
    const laterTurn = lastCall();

    const earlierMessages = messagesOf(earlierTurn);
    const laterMessages = messagesOf(laterTurn);
    expect(bytesOf(systemTextOf(laterTurn.prompt))).toBe(
      bytesOf(systemTextOf(earlierTurn.prompt))
    );
    expect(bytesOf(laterTurn.tools)).toBe(bytesOf(earlierTurn.tools));
    expect(bytesOf(laterMessages.slice(0, earlierMessages.length))).toBe(
      bytesOf(earlierMessages)
    );
    expect(laterMessages[earlierMessages.length]).toEqual({
      role: "assistant",
      content: [{ type: "text", text: "Kept." }],
    });
    const newOwnerMessage = lastUserTextOf(laterTurn.prompt);
    expect(laterMessages).toHaveLength(earlierMessages.length + 2);
    expect(newOwnerMessage.startsWith(turnContextLabel)).toBe(true);
    expect(textAfterContextBlock(newOwnerMessage)).toBe("thanks");
  });

  it("has a system message with no time, Profile, or situation that is the same bytes for two Owners and two Turns", async () => {
    await ownerInWarsaw(100_429);
    scriptModel([
      {
        callTool: updateProfileToolName,
        input: {
          action: "add",
          kind: "fact",
          text: "I live by the sea",
        },
      },
      { say: "Noted." },
    ]);
    await ownerSays(100_429, "I live by the sea", 1);
    const firstOwnerFirstTurn = systemTextOf(lastCall().prompt);
    await ownerSays(100_429, "hello", 2);
    const firstOwnerSecondTurn = systemTextOf(lastCall().prompt);

    await ownerInWarsaw(150_010);
    await ownerSays(150_010, "hello", 3);
    const secondOwner = systemTextOf(lastCall().prompt);

    expect(firstOwnerSecondTurn).toBe(firstOwnerFirstTurn);
    expect(secondOwner).toBe(firstOwnerFirstTurn);
    expect(firstOwnerFirstTurn).not.toContain("Current local time");
    for (const phrase of [
      ...mainConversationRulePhrases,
      offeredChangeRulePhrase,
    ]) {
      expect(firstOwnerFirstTurn).toContain(phrase);
    }
    for (const phrase of sideSessionRulePhrases) {
      expect(firstOwnerFirstTurn).not.toContain(phrase);
    }
    expect(firstOwnerFirstTurn).not.toContain("Europe/Warsaw");
    expect(firstOwnerFirstTurn).not.toContain("Profile of the Owner is empty");
    expect(firstOwnerSecondTurn).not.toContain("I live by the sea");
    expect(contextBlockOf(lastCall().prompt, ownerContextLabel)).toContain(
      "Europe/Warsaw"
    );
  });

  it("leaves no Turn progress row of a Turn once it is done", async () => {
    const ownerId = await ownerInWarsaw(100_431);
    scriptModel([
      { callTool: notesToolName, input: { op: "add", text: "Call Ana" } },
      { say: "Kept." },
    ]);
    await ownerSays(100_431, "keep: call Ana", 1);

    await vi.waitFor(async () => {
      expect(await storedRowsOf(ownerId, "turn_progress")).toEqual([]);
      expect(await storedRowsOf(ownerId, "turn_context_blocks")).toEqual([]);
    });
  });
});
