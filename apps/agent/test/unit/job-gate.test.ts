import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  noDecidingValues,
  textArgument,
} from "../../src/approval/deciding-values.ts";
import type { TurnTrust } from "../../src/approval/turn-trust.ts";
import { agentTool } from "../../src/model-gateway/agent-tool.ts";
import { inProcessToolHost } from "../../src/model-gateway/in-process-tool-host.ts";
import { alwaysAskReview } from "../../src/model-gateway/tool-approval.ts";
import type { CallReview } from "../../src/model-gateway/tool-approval.ts";

const SendInput = z.object({ to: z.string() });

const isSendInput = (value: unknown): value is z.infer<typeof SendInput> =>
  SendInput.safeParse(value).success;

const sendGrant = {
  isInput: isSendInput,
  of: () => ({
    kind: "test/send",
    boundArguments: new Set(["to"]),
    boundedValueArguments: new Set<string>(),
    idsNotReadFromContainer: new Set<string>(),
    isCoveredBy: () => Effect.succeed(true),
    offer: Effect.succeedNone,
  }),
};

const sendTool = {
  inputSchema: SendInput,
  decidingValues: noDecidingValues,
  approvalSummary: {
    isInput: isSendInput,
    of: ({ to }: z.infer<typeof SendInput>) => Effect.succeed(`Send to ${to}`),
  },
  execute: () => Effect.succeed("sent"),
};

const tools = {
  read_tool: agentTool({
    ...sendTool,
    description: "A Read tool",
    callClass: "Read",
    grant: sendGrant,
  }),
  undoable_tool: agentTool({
    ...sendTool,
    description: "An Undoable tool",
    callClass: "Undoable",
    grant: sendGrant,
  }),
  lasting_tool: agentTool({
    ...sendTool,
    description: "A Lasting tool",
    callClass: "Lasting",
    grant: sendGrant,
  }),
  lasting_text_tool: agentTool({
    ...sendTool,
    description: "A Lasting tool that sends text of the model",
    callClass: "Lasting",
    decidingValues: () =>
      Effect.succeed(textArgument("arguments.text", "see you at eight")),
    grant: sendGrant,
  }),
  instruction_tool: agentTool({
    ...sendTool,
    description: "An Undoable tool that stores a Standing Instruction",
    callClass: "Undoable",
    standingInstruction: {
      isInput: isSendInput,
      of: () => ({ texts: ["send it to anna"] }),
    },
  }),
  blocked_tool: agentTool({
    ...sendTool,
    description: "A Blocked tool",
    callClass: "Blocked",
  }),
};

const trustedRunWithOwnerWords: TurnTrust = {
  current: () => "owner",
  readOwnOutsideText: () => false,
  change: () => Option.none(),
  sourceConnections: () => [],
  ownAccountsRead: () => [],
  isFoundUrl: () => false,
  ownerWords: () => Option.some("send it to anna"),
  gotUntrustedFileText: () => false,
  mayHoldPrivateText: () => false,
  knowsPrivateText: () => false,
  readToolResults: () => {},
};

const jobTurnTrust: TurnTrust = {
  ...trustedRunWithOwnerWords,
  current: () => "untrusted",
  readOwnOutsideText: () => true,
  ownerWords: () => Option.none(),
};

const reviewWithLiveGrant: CallReview = {
  ...alwaysAskReview,
  coveringGrant: () =>
    Effect.succeedSome({ grantId: "grant-1", words: "to anna" }),
  admitGrant: () => Effect.void,
};

const statusesOf = (callReview: CallReview) => {
  const host = inProcessToolHost({
    tools,
    turnGate: {
      trust: jobTurnTrust,
      approvalMode: "AskOwner",
      callReview,
      runWithoutOwnerWords: true,
      eachLastingChangeWaitsForTap: true,
    },
  });
  return Effect.runPromise(
    Effect.forEach(Object.keys(tools), (toolName) =>
      host
        .approvalStatusOf({
          toolCallId: `call-${toolName}`,
          toolName,
          input: { to: "anna" },
        })
        .pipe(
          Effect.map((status) => [
            toolName,
            typeof status === "object" ? status.type : status,
          ])
        )
    ).pipe(Effect.map((entries) => Object.fromEntries(entries)))
  );
};

describe("the gate of a Job Turn", () => {
  it("runs an Undoable change, asks the Owner for a Lasting change with no Grant, refuses a Standing Instruction, and keeps reads and blocked calls as they are", async () => {
    expect(await statusesOf(alwaysAskReview)).toEqual({
      read_tool: "not-applicable",
      undoable_tool: "not-applicable",
      lasting_tool: "user-approval",
      lasting_text_tool: "user-approval",
      instruction_tool: "denied",
      blocked_tool: "denied",
    });
  });

  it("runs a Lasting change that a live Grant covers in full, and asks for one with text of the model", async () => {
    expect(await statusesOf(reviewWithLiveGrant)).toEqual({
      read_tool: "not-applicable",
      undoable_tool: "not-applicable",
      lasting_tool: "not-applicable",
      lasting_text_tool: "user-approval",
      instruction_tool: "denied",
      blocked_tool: "denied",
    });
  });
});
