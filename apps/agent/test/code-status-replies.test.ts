import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { codeStatusTextOf } from "../src/personal-agent/code-status-text.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const status = codeStatusTextOf("Proposal lJKip7x0 (offer_form): withdrawn");

const statusWords = "Card status that code wrote";

const ownerSays = async (userId: number, text: string) => {
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(
    () => expect(fakeTelegram.sent).toHaveLength(sentBefore + 1),
    { timeout: 10_000 }
  );
};

const lastSentText = () => fakeTelegram.sent.at(-1)?.body.text;

const storedReply = async (ownerId: string) => {
  const agent = await personalAgentFor(
    env.PERSONAL_AGENT,
    OwnerIdSchema.make(ownerId)
  );
  return await vi.waitFor(async () => {
    const rows = await runInDurableObject(agent, (_, state) =>
      state.storage.sql
        .exec<{ message: string; kind: string }>(
          "SELECT message, kind FROM conversation_messages ORDER BY sequence"
        )
        .toArray()
    );
    expect(rows.at(-1)?.kind).toBe("reply");
    return rows.map(({ message }) => message).join("\n");
  });
};

beforeEach(() => {
  resetFakes();
});

describe("A reply with a copied card status", () => {
  it.each([
    {
      place: "at the end",
      userId: 100_531,
      say: `A new form comes.${status}`,
      rest: "A new form comes.",
    },
    {
      place: "in the middle",
      userId: 100_532,
      say: `One. ${status} Two.`,
      rest: "One. Two.",
    },
  ])("is sent and stored without it $place", async ({ userId, say, rest }) => {
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([{ say }]);
    await ownerSays(userId, "three people");
    expect(lastSentText()).toBe(rest);
    const stored = await storedReply(ownerId);
    expect(stored).toContain(rest);
    expect(stored).not.toContain(statusWords);
  });

  it("is no reply when it has only the status, and the model step runs again", async () => {
    const ownerId = await ownerInWarsaw(100_533);
    scriptModel([{ say: status }, { say: "A new form comes." }]);
    await ownerSays(100_533, "three people");
    expect(fakeTelegram.sent).toHaveLength(1);
    expect(lastSentText()).toBe("A new form comes.");
    expect(fakeModel.doGenerateCalls).toHaveLength(2);
    expect(await storedReply(ownerId)).not.toContain(statusWords);
  });

  it("keeps the status out of the text beside a stored tool call", async () => {
    const ownerId = await ownerInWarsaw(100_534);
    scriptModel([
      {
        callTools: [
          { tool: notesToolName, input: { op: "search", query: "gift" } },
        ],
        say: `I look.${status}`,
      },
      { say: "You have none." },
    ]);
    await ownerSays(100_534, "what reminders do I have?");
    const stored = await storedReply(ownerId);
    expect(stored).toContain("I look.");
    expect(stored).not.toContain(statusWords);
  });
});
