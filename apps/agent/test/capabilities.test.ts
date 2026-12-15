import { beforeEach, describe, expect, it, vi } from "vitest";

import { connectMcpServerToolName } from "../src/mcp/mcp-tool-names.ts";
import type { AgentTool, AgentTools } from "../src/model-gateway/agent-tool.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { everyToolSet } from "./every-tool-set.ts";
import { fakeModel, fakeTelegram, fakeTool, resetFakes } from "./fakes.ts";
import { honestResultPhrase } from "./honest-result-phrase.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const firstCall = () => fakeModel.doGenerateCalls[0];

const systemPromptOfFirstCall = () => {
  const system = firstCall()?.prompt.find(
    (message) => message.role === "system"
  );
  return system?.role === "system" ? system.content : "";
};

const toolNamesOfFirstCall = () =>
  (firstCall()?.tools ?? [])
    .map((tool) => tool.name)
    .filter((name) => name !== fakeTool.name);

const descriptionOfFirstCall = (toolName: string) => {
  const tool = (firstCall()?.tools ?? []).find(
    (candidate) => candidate.name === toolName
  );
  return tool?.type === "function" ? tool.description : "";
};

const namesOfToolsWith = (
  tools: AgentTools,
  holds: (tool: AgentTool) => boolean
) =>
  Object.entries(tools).flatMap(([name, tool]) => (holds(tool) ? [name] : []));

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

describe("The tool descriptions", () => {
  it("leave the rule for honest results to the system text", async () => {
    const { ownerMessage = {} } = await everyToolSet();

    expect(
      namesOfToolsWith(ownerMessage, ({ description }) =>
        honestResultPhrase.test(description)
      )
    ).toStrictEqual([]);
  });
});

describe("The abilities list", () => {
  it("gets a group and a hint from each tool of the main Conversation, and the Core tools of decision 0115", async () => {
    const { ownerMessage = {} } = await everyToolSet();

    expect(
      namesOfToolsWith(
        ownerMessage,
        ({ ability }) => ability === undefined || ability.hint.trim() === ""
      )
    ).toStrictEqual([]);
    expect(
      namesOfToolsWith(
        ownerMessage,
        ({ ability }) => ability?.core === true
      ).toSorted()
    ).toStrictEqual([
      "call_mcp_tool",
      "capture_note",
      "close_open_loop",
      "find_mcp_tools",
      "learn_style",
      "list_open_loops",
      "list_schedules",
      "make_proposal",
      "react",
      "search_notes",
      "search_web",
      "set_schedule",
      "stay_silent",
    ]);
  });

  it("has one line for each tool of the Turn, with its name and hint", async () => {
    const { ownerMessage = {} } = await everyToolSet();
    await addOwner(8310);
    await telegramWebhook(textUpdate({ fromUserId: 8310, text: "hi" }));
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });

    expect(abilityLinesOfFirstCall().toSorted()).toStrictEqual(
      Object.entries(ownerMessage)
        .map(([name, { ability }]) => `- ${name}: ${ability?.hint}`)
        .toSorted()
    );
    expect(systemPromptOfFirstCall()).toContain(
      "\nSchedules:\n- set_schedule: "
    );
  });
});

describe("Capabilities in the system prompt", () => {
  it("says where the answer to a question about its abilities comes from, what the agent cannot do, and when an MCP call runs", async () => {
    await addOwner(8301);
    await telegramWebhook(
      textUpdate({ fromUserId: 8301, text: "what can you do?" })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });

    const prompt = systemPromptOfFirstCall();
    expect(prompt).toContain("never from your earlier replies");
    expect(prompt).toContain("You cannot open links");
    for (const callRule of [
      "A tool with readOnlyHint true is a read tool.",
      "Each other tool with destructiveHint false is a write tool.",
      "Each other tool, also a tool with no hints, is a destructive tool.",
      "can say otherwise for a tool, or for one value of an argument.",
      "the profile can only make the tool stricter than its annotations say.",
      "A call with a mark is at least destructive.",
      "A read call runs at once.",
      "In a reply to the Owner, a write call runs at once when the Turn is not untrusted.",
      "A destructive call waits for the Owner to approve it.",
      "A blocked call never runs, also where another rule says that a call waits.",
      "A service is a source when its text from outside reached this Turn: in a tool result, or in an earlier message that it reads.",
      "This holds also when a summary or a short stand-in now replaces that text.",
      "In an untrusted Turn, a call to a service that is not a source waits for the Owner to approve it, also a read call.",
      "A read call of an unchanged pinned tool can run at once when each argument is a number, a date, a yes or no, or a value from a fixed list.",
      "An id that an earlier read of that service returned can also count.",
      "When only this rule lets it run, its result does not make the service a source.",
      "In an untrusted Turn, a safety check decides each other write call to a source.",
      "There, a call that changes a connected service becomes a Proposal or is refused.",
      "There, a read call that would wait is refused.",
    ]) {
      expect(prompt).toContain(callRule);
    }
    expect(prompt).not.toContain("a tool whose definition is not pinned");
    expect(prompt).not.toContain("Only reading tools run now");
  });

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

  it("names the buttons, both forms of a Proposal, its Choices, its limits, and withdraw", async () => {
    await addOwner(8307);
    await telegramWebhook(
      textUpdate({ fromUserId: 8307, text: "do you have buttons?" })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });

    const prompt = systemPromptOfFirstCall();
    for (const sentence of [
      "Approval: the calls of one run that wait for Approval share one set of buttons. One call gets Approve, Reject, and Details. Several calls get Approve all, Reject all, and Details.",
      "A scheduled or proactive run is a Scheduled Task, the Brief, or a follow-up. Such a run can send one change in a connected service as a Proposal. That Proposal has Approve, Reject, and Details. In your reply to the Owner, and in such a run, you can also offer Choices (make_proposal). One message has at most 3 Proposals.",
      "Choices: 1 to 5 buttons. Each Choice has the name that you give it and makes up to 10 changes. A change can be in your own data: Notes and Open Loops, Schedules, the Profile, the time zone, Quiet Hours, the Budget, mutes, and the Identity Preset. It can also be in a connected service (an action of call_mcp_tool), or the disconnect of a service.",
      'one of them can instead change nothing, as a "no" answer. A scheduled or proactive run cannot offer to keep a new Note.',
      "When the Owner cannot undo a change, code also adds Details, and with only one button also Reject.",
      "It makes the changes in order and stops at the first one that fails, is not confirmed, or gets a question of a service. A text message never runs a Proposal. A Proposal that the Owner does not answer expires, and a later tap runs nothing.",
      "In a Turn that read text from outside, a safety check reads each offered action with the name of its button. It can remove a button before the Owner gets it.",
      "A question that a connected service asks during a call, also during a tap, gets a button for each answer, and Decline. After such a question of a tap, code makes no later change of that button. A call inside a scheduled or proactive run gets no such question buttons.",
      "Withdraw an open Proposal of yours, or a Batch of your calls that waits for Approval (withdraw_proposal), for example after the Owner answered it in words. Its buttons close, its message shows that it was withdrawn, and a later tap runs nothing. You cannot withdraw a single Approval or a question of a service, and a scheduled or proactive run cannot withdraw.",
    ]) {
      expect(prompt).toContain(sentence);
    }
  });

  it("tells the model that only a call of connect_mcp_server sends the Connect button", async () => {
    await addOwner(8306);
    await telegramWebhook(
      textUpdate({ fromUserId: 8306, text: "connect the test server" })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });

    const prompt = systemPromptOfFirstCall();
    expect(prompt).toContain(
      `Code sends the Connect or Reconnect button of a service only after a call of ${connectMcpServerToolName} succeeded in this Turn`
    );
    expect(prompt).toContain(
      "never say that a Connect or Reconnect button comes"
    );
    expect(prompt).toContain("any service whose state is not ready");
    expect(descriptionOfFirstCall(connectMcpServerToolName)).toContain(
      "Without a successful call of this tool in this Turn, no Connect button comes"
    );
  });

  it("offers stay_silent and react in an Owner message Turn, also for an untrusted Event", async () => {
    await addOwner(8302);
    await telegramWebhook(textUpdate({ fromUserId: 8302, text: "ok" }));
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });
    expect(toolNamesOfFirstCall()).toContain(staySilentToolName);
    expect(systemPromptOfFirstCall()).toContain(staySilentToolName);
    expect(toolNamesOfFirstCall()).toContain(reactToolName);
    expect(systemPromptOfFirstCall()).toContain(`call ${reactToolName}`);

    resetFakes();
    await addOwner(8303);
    await telegramWebhook(
      textUpdate({
        fromUserId: 8303,
        text: "ok",
        forwardOrigin: {
          type: "user",
          sender_user: { id: 5, is_bot: false, first_name: "Ana" },
          date: 1_794_000_000,
        },
      })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 10_000,
    });
    expect(toolNamesOfFirstCall()).toContain(staySilentToolName);
    expect(systemPromptOfFirstCall()).toContain(staySilentToolName);
    expect(toolNamesOfFirstCall()).toContain(reactToolName);
    expect(systemPromptOfFirstCall()).toContain(`call ${reactToolName}`);
  });
});
