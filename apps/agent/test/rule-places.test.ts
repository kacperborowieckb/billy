import { describe, expect, it } from "vitest";

import { browserLookUpRule } from "../src/background-job/browser-look-up-rule.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { scriptUseRule } from "../src/code-mode/script-use-rule.ts";
import type { AgentTools } from "../src/model-gateway/agent-tool.ts";
import { answerFormRule } from "../src/personal-agent/answer-form-rule.ts";
import { mainConversationInstructions } from "../src/personal-agent/main-conversation-instructions.ts";
import { systemPrompt } from "../src/personal-agent/system-prompt.ts";
import { everyToolSet } from "./every-tool-set.ts";

const systemTextWith = (runTools: AgentTools) =>
  systemPrompt({
    behavior: defaultBehaviorConfig,
    tools: runTools,
    instructions: mainConversationInstructions([]),
  });

describe("The rule for when to write a Script", () => {
  it("is in the system text only of a run that has run_script", async () => {
    const { ownerMessage = {}, proactive = {} } = await everyToolSet();

    expect(systemTextWith(ownerMessage)).toContain(scriptUseRule);
    expect(systemTextWith(proactive)).not.toContain(scriptUseRule);
  });
});

describe("The rule for when to look something up with a browser", () => {
  it("is in the system text only of a run that can start a Background Job", async () => {
    const { ownerMessage = {}, proactive = {} } = await everyToolSet();
    const pageLimit = "You cannot do anything else on a page in this chat.";

    expect(systemTextWith(ownerMessage)).toContain(browserLookUpRule);
    expect(systemTextWith(ownerMessage)).not.toContain(pageLimit);
    expect(systemTextWith(proactive)).not.toContain(browserLookUpRule);
    expect(systemTextWith(proactive)).toContain(pageLimit);
  });
});

describe("The rules for the form of an answer and for the offer of a page", () => {
  it("let only a run that can make a page choose one", async () => {
    const { ownerMessage = {}, proactive = {} } = await everyToolSet();

    expect(systemTextWith(ownerMessage)).toContain(answerFormRule);
    expect(systemTextWith(proactive)).not.toContain(answerFormRule);
  });
});
