import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { noDecidingValues } from "../../src/approval/deciding-values.ts";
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
  change: () => Option.none(),
  sourceConnections: () => [],
  isFoundUrl: () => false,
  ownerWords: () => Option.some("send it to anna"),
  gotUntrustedFileText: () => false,
  readToolResults: () => {},
};

const reviewWithLiveGrant: CallReview = {
  ...alwaysAskReview,
  coveringGrant: () =>
    Effect.succeedSome({ grantId: "grant-1", words: "to anna" }),
  admitGrant: () => Effect.void,
};

const statusesOf = (eachLastingChangeWaitsForTap: boolean) => {
  const host = inProcessToolHost({
    tools,
    turnGate: {
      trust: trustedRunWithOwnerWords,
      approvalMode: "AskOwner",
      callReview: reviewWithLiveGrant,
      eachLastingChangeWaitsForTap,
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

describe("the gate of a run in which each lasting change waits for a tap", () => {
  it("runs an Undoable change, asks the Owner for a Lasting change that a live Grant and Owner words would let run, refuses a Standing Instruction, and keeps reads and blocked calls as they are", async () => {
    expect(await statusesOf(false)).toEqual({
      read_tool: "not-applicable",
      undoable_tool: "not-applicable",
      lasting_tool: "not-applicable",
      instruction_tool: "not-applicable",
      blocked_tool: "denied",
    });
    expect(await statusesOf(true)).toEqual({
      read_tool: "not-applicable",
      undoable_tool: "not-applicable",
      lasting_tool: "user-approval",
      instruction_tool: "denied",
      blocked_tool: "denied",
    });
  });
});
