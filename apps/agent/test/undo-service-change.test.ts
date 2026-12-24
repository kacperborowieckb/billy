import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { fakeMcpCardId, fakeMcpTools } from "../control/fake-mcp-server.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { productionMcpCatalog } from "../src/mcp/mcp-catalog-for-env.ts";
import { mcpCatalogProblems } from "../src/mcp/mcp-catalog.ts";
import type { McpCatalogTool } from "../src/mcp/mcp-catalog.ts";
import { mcpInverseArgumentsOf } from "../src/mcp/mcp-inverse-call.ts";
import {
  serviceUndoRefusedMessage,
  serviceUndoUnavailableMessage,
} from "../src/mcp/mcp-service-undo.ts";
import {
  testMcpCatalogEntry,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { mcpFingerprintsOf } from "../src/mcp/mcp-tool-fingerprint.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-output.ts";
import {
  fakeMcpServer,
  fakeMcpServerUrl,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import { approvalsOf, pressApprove } from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { withTold } from "./receipt-lines.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { seedUntrustedHistory } from "./untrusted-history.ts";
import { keepUntrustedNote, readUntrustedNote } from "./untrusted-note.ts";

const ownerWithConnection = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  await env.MCP_HUB.getByName(ownerId).addConnection(
    testMcpCatalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  return ownerId;
};

const addCard = {
  callTool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "add_card",
    arguments: { id: "client-id", board: "home" },
  },
};

const undoFirst = {
  callTool: undoReceiptItemToolName,
  input: { itemId: "u1" },
};

const say = async (userId: number, text: string, reply: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.at(-1)?.body.text).toContain(reply),
    { timeout: 10_000 }
  );
};

const undoOutput = () =>
  JSON.stringify(
    (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
      .flatMap((message) => (message.role === "tool" ? message.content : []))
      .findLast(
        (part) =>
          part.type === "tool-result" &&
          part.toolName === undoReceiptItemToolName
      )
  );

const undoneRows = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) =>
      state.storage.sql
        .exec<{ undone: number }>(
          "SELECT undone_at IS NOT NULL AS undone FROM receipt_undos"
        )
        .toArray()
  );

const askUndo = async (userId: number) => {
  scriptReviewer([{ answer: "allow" }]);
  scriptModel([undoFirst, { say: "Answered." }]);
  await say(userId, "undo that", "Answered.");
};

const addThenUndo = async (userId: number) => {
  scriptModel([addCard, { say: "Added." }]);
  await say(userId, "add the card", "Added.");
  await askUndo(userId);
};

beforeEach(() => {
  resetFakes();
});

describe("the undo of a service change", { timeout: 60_000 }, () => {
  it("calls the inverse tool with the id of the result, not the id of the input", async () => {
    const ownerId = await ownerWithConnection(100_681);

    await addThenUndo(100_681);

    expect(fakeMcpServer.calls).toEqual([
      { tool: "add_card", arguments: { id: "client-id", board: "home" } },
      {
        tool: "remove_card",
        arguments: { cardId: fakeMcpCardId, board: "home" },
      },
    ]);
    expect(await undoneRows(ownerId)).toEqual([{ undone: 1 }]);
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain("Answered.");
  });

  it("says that it is not sure about a change whose result has no id, also when the model says that it is done", async () => {
    await ownerWithConnection(100_688);
    fakeMcpServer.answerWith((tool) =>
      tool === "add_card" ? textResult("Card added") : undefined
    );
    scriptModel([addCard, { say: "Added." }]);

    await say(100_688, "add the card", "Added.");

    expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
      withTold(
        "Added.",
        "I am not sure that I changed something in Test server."
      )
    );
    expect(fakeTelegram.sent.at(-1)?.body.reply_markup).toBeUndefined();
    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      "code cannot say that this change is done"
    );
  });

  it("runs an inverse that deletes an item of the service with no Approval", async () => {
    const ownerId = await ownerWithConnection(100_686);

    await addThenUndo(100_686);

    expect(fakeMcpServer.calls.at(-1)?.tool).toBe("remove_card");
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("changes nothing and stays undoable when the service refuses the inverse call", async () => {
    const ownerId = await ownerWithConnection(100_682);
    fakeMcpServer.answerWith((name) =>
      name === "remove_card"
        ? { content: [{ type: "text", text: "No such card" }], isError: true }
        : undefined
    );

    await addThenUndo(100_682);

    expect(undoOutput()).toContain(serviceUndoRefusedMessage);
    expect(await undoneRows(ownerId)).toEqual([{ undone: 0 }]);
  });

  it("also reverses a change that ran after the Owner approved it", async () => {
    const ownerId = await ownerWithConnection(100_684);
    await seedUntrustedHistory(ownerId);
    scriptModel([addCard, { say: "The add waits." }]);
    await say(100_684, "add the card", "waits for your Approval:");
    const [approval] = await approvalsOf(ownerId);
    scriptModel([{ say: "Added after your tap." }]);
    await pressApprove(100_684, approval as ApprovalRow);
    await vi.waitFor(
      () =>
        expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
          "Added after your tap."
        ),
      { timeout: 10_000 }
    );

    expect(await rowsOf(ownerId, "SELECT listed FROM receipt_undos")).toEqual([
      { listed: 1 },
    ]);
    expect(
      await rowsOf(ownerId, "SELECT change FROM changes_without_undo")
    ).toEqual([]);

    await askUndo(100_684);

    expect(fakeMcpServer.calls.at(-1)).toEqual({
      tool: "remove_card",
      arguments: { cardId: fakeMcpCardId, board: "home" },
    });
  });

  it("sends the inverse call once after the Owner taps Approve on an undo that follows text from outside", async () => {
    const ownerId = await ownerWithConnection(100_685);
    scriptModel([addCard, { say: "Added." }]);
    await say(100_685, "add the card", "Added.");
    await keepUntrustedNote(ownerId, "undo the card");
    scriptModel([readUntrustedNote, undoFirst, { say: "The undo waits." }]);
    await say(100_685, "what did Ana write?", "Undo: test server: remove card");
    const [approval] = await approvalsOf(ownerId);
    scriptModel([{ say: "Reversed after your tap." }]);

    await pressApprove(100_685, approval as ApprovalRow);
    await vi.waitFor(
      () =>
        expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
          "Reversed after your tap."
        ),
      { timeout: 10_000 }
    );

    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toEqual([
      "add_card",
      "remove_card",
    ]);
    expect(await undoneRows(ownerId)).toEqual([{ undone: 1 }]);
  });

  it("sends nothing when the inverse tool no longer matches its pin", async () => {
    const ownerId = await ownerWithConnection(100_683);
    scriptModel([addCard, { say: "Added." }]);
    await say(100_683, "add the card", "Added.");
    fakeMcpServer.useTools(
      fakeMcpTools.map((tool) =>
        tool.name === "remove_card"
          ? { ...tool, description: "Remove every card" }
          : tool
      )
    );
    await env.MCP_HUB.getByName(ownerId).refreshToolCatalog(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );

    await askUndo(100_683);

    expect(
      JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)
    ).not.toContain("- u1:");
    expect(undoOutput()).toContain(serviceUndoUnavailableMessage);
    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toEqual(["add_card"]);
  });
});

const profileTools = [
  ...productionMcpCatalog.flatMap(({ tools }) => tools),
  ...testMcpCatalogEntry(fakeMcpServerUrl).tools,
];

describe("the pinned definitions of a Reviewed Profile", () => {
  it("have the fingerprint of their pin", async () => {
    const pinned = profileTools.flatMap(
      ({ name, fingerprint, pinnedDefinition }) =>
        pinnedDefinition === undefined
          ? []
          : [{ name, fingerprint, ...pinnedDefinition }]
    );

    const computed = await Promise.all(
      pinned.map(async (tool) => {
        const fingerprints = await mcpFingerprintsOf([tool]);
        return fingerprints[tool.name];
      })
    );

    expect(computed).toEqual(pinned.map(({ fingerprint }) => fingerprint));
    expect(pinned.map(({ name }) => name)).toContain("create_event");
  });
});

const entryWithInverse = (
  change: (tool: McpCatalogTool) => McpCatalogTool,
  name = "add_card"
) => {
  const entry = testMcpCatalogEntry(fakeMcpServerUrl);
  return {
    ...entry,
    tools: entry.tools.map((tool) =>
      tool.name === name ? change(tool) : tool
    ),
  };
};

const mappedTo =
  (
    args: NonNullable<McpCatalogTool["inverse"]>["arguments"],
    tool = "remove_card"
  ) =>
  (listed: McpCatalogTool): McpCatalogTool => ({
    ...listed,
    inverse: { tool, arguments: args },
  });

const resultId = { _tag: "ResultField", field: "id" } as const;

describe("the inverse mapping of a Reviewed Profile", () => {
  it.each([
    {
      misfit: "an argument that the inverse tool lacks",
      entry: entryWithInverse(mappedTo({ cardId: resultId, color: resultId })),
      problem: "the inverse tool has no argument color",
    },
    {
      misfit: "a call argument that the tool lacks",
      entry: entryWithInverse(
        mappedTo({ cardId: { _tag: "CallArgument", argument: "color" } })
      ),
      problem: "the call has no argument color",
    },
    {
      misfit: "a required argument with no source",
      entry: entryWithInverse(
        mappedTo({ board: { _tag: "CallArgument", argument: "board" } })
      ),
      problem: "needs the argument cardId",
    },
    {
      misfit: "a required argument from an optional one",
      entry: entryWithInverse(
        mappedTo({ cardId: { _tag: "CallArgument", argument: "board" } })
      ),
      problem: "needs the argument cardId",
    },
    {
      misfit: "an inverse tool that the profile does not list",
      entry: entryWithInverse(mappedTo({ cardId: resultId }, "burn_card")),
      problem: "which it does not list",
    },
    {
      misfit: "an inverse argument with a limit that the call does not have",
      entry: entryWithInverse(
        (tool) => ({
          ...tool,
          pinnedDefinition: {
            description: "Remove a card from a board",
            inputSchema: {
              type: "object",
              properties: {
                cardId: { type: "string" },
                board: { type: "string", maxLength: 5 },
              },
              required: ["cardId"],
            },
          },
        }),
        "remove_card"
      ),
      problem: "does not accept each value of board",
    },
    {
      misfit: "an inverse tool with no pin",
      entry: entryWithInverse(
        ({ fingerprint: _pin, ...tool }) => tool,
        "remove_card"
      ),
      problem: "remove_card has no pin",
    },
  ])("fails to load with $misfit", ({ entry, problem }) => {
    expect(mcpCatalogProblems([entry]).join("; ")).toContain(problem);
  });

  it("gives no call when the result holds no id", () => {
    const inverse = {
      tool: "remove_card",
      arguments: { cardId: resultId },
    };

    expect(
      mcpInverseArgumentsOf(inverse, {
        args: { id: "client-id" },
        result: { text: "added", structured: null },
      })
    ).toBeUndefined();
  });
});
