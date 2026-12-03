import { beforeEach, describe, expect, it, vi } from "vitest";

import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { useFakeClock } from "./fake-clock.ts";
import {
  fakeTelegram,
  resetFakes,
  scriptModel,
  takeUndecodedToolCalls,
} from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

useFakeClock();

beforeEach(() => {
  resetFakes();
});

const sendAndWaitForReply = async (userId: number) => {
  await addOwner(userId);
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "keep this" }));
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
    timeout: 10_000,
  });
};

describe("a scripted tool call whose input does not decode", () => {
  it("is reported to the test", async () => {
    scriptModel([
      { callTool: captureNoteToolName, input: { unknownField: "x" } },
      { say: "Done" },
    ]);

    await sendAndWaitForReply(7801);

    expect(takeUndecodedToolCalls()).toEqual([captureNoteToolName]);
  });

  it("is not reported when the test scripts the failure on purpose", async () => {
    scriptModel([
      {
        callTool: captureNoteToolName,
        input: { unknownField: "x" },
        refusedInput: true,
      },
      { say: "Done" },
    ]);

    await sendAndWaitForReply(7802);

    expect(takeUndecodedToolCalls()).toEqual([]);
  });

  it("is not reported when the input decodes", async () => {
    scriptModel([
      { callTool: captureNoteToolName, input: { text: "keep this" } },
      { say: "Done" },
    ]);

    await sendAndWaitForReply(7803);

    expect(takeUndecodedToolCalls()).toEqual([]);
  });
});
