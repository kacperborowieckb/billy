import { beforeEach, describe, expect, it, vi } from "vitest";

import { endOnboardingToolName } from "../src/onboarding/end-onboarding-tool.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { everyToolSet } from "./every-tool-set.ts";
import { fakeModel, fakeTelegram, resetFakes } from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const firstCall = () => fakeModel.doGenerateCalls[0];

const systemPromptOfFirstCall = () => {
  const system = firstCall()?.prompt.find(
    (message) => message.role === "system"
  );
  return system?.role === "system" ? system.content : "";
};

const abilityLinesOfFirstCall = () => {
  const prompt = systemPromptOfFirstCall();
  return prompt
    .slice(
      prompt.indexOf("What you can do."),
      prompt.indexOf("Rules for your abilities:")
    )
    .split("\n")
    .filter((line) => line.startsWith("- "));
};

beforeEach(() => {
  resetFakes();
});

describe("The abilities list", () => {
  it("has one line for each tool of the Turn, with its name and hint, and none for the end of an onboarding that is not open", async () => {
    const { ownerMessage = {} } = await everyToolSet();
    await addOwner(8310);
    await telegramWebhook(textUpdate({ fromUserId: 8310, text: "hi" }));
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });

    expect(abilityLinesOfFirstCall().toSorted()).toStrictEqual(
      Object.entries(ownerMessage)
        .filter(([name]) => name !== endOnboardingToolName)
        .map(([name, { ability }]) => `- ${name}: ${ability?.hint}`)
        .toSorted()
    );
    expect(systemPromptOfFirstCall()).toContain("\nSchedules:\n- schedules: ");
  });
});

describe("Capabilities in the system prompt", () => {
  it("gives every tool of an Owner message Turn an object input schema, which Claude requires", async () => {
    await addOwner(8309);
    await telegramWebhook(textUpdate({ fromUserId: 8309, text: "hi" }));
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });

    const inputTypes = Object.fromEntries(
      (firstCall()?.tools ?? []).flatMap((tool) =>
        tool.type === "function" ? [[tool.name, tool.inputSchema.type]] : []
      )
    );
    expect(Object.keys(inputTypes)).toContain(staySilentToolName);
    for (const [name, type] of Object.entries(inputTypes)) {
      expect({ name, type }).toStrictEqual({ name, type: "object" });
    }
  });
});
