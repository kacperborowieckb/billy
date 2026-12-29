import type { ModelMessage } from "ai";
import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { callClassified } from "../../src/approval/call-class.ts";
import { storingNoStandingInstruction } from "../../src/approval/standing-instruction.ts";
import { gateDecisionOf } from "../../src/approval/tool-gate.ts";
import { turnTrustGiven } from "../../src/approval/turn-trust.ts";
import type {
  TurnTrust,
  TurnTrustSource,
} from "../../src/approval/turn-trust.ts";
import { startPartsOfBurst } from "../../src/background-job/job-start.ts";
import {
  jobTrustOf,
  jobTurnTrustSourceOf,
  raisedTrust,
} from "../../src/background-job/job-trust.ts";
import type { JobTrust } from "../../src/background-job/job-trust.ts";
import { runBrowserTaskToolName } from "../../src/browser-task/browser-task-names.ts";
import { runScriptToolName } from "../../src/code-mode/script-api.ts";
import { markUntrustedFileText } from "../../src/file/file-text.ts";
import { filesToolName } from "../../src/file/file-tool-names.ts";
import { testMcpCatalogId } from "../../src/mcp/mcp-test-catalog.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../../src/mcp/mcp-tool-names.ts";
import { noReadUrl } from "../../src/model-gateway/agent-tool.ts";
import { markUntrustedContent } from "../../src/notes/note.ts";
import { notesToolName } from "../../src/notes/notes-tool-names.ts";
import { readPageToolName } from "../../src/page-read/page-read-names.ts";
import type { OwnerMessageEvent } from "../../src/personal-agent/inbox.ts";
import { searchWebToolName } from "../../src/web-search/web-search-names.ts";
import { workLogToolName } from "../../src/work-log/work-log-tool-names.ts";

const siteUrl = "https://flats.test/list";
const goal = `Find a flat on ${siteUrl}`;
const outsideText = markUntrustedContent("Text from outside.");
const outsideFileText = markUntrustedFileText("Text of a File.");

const startStates = [
  "untrusted Routine",
  "untrusted chat",
  "forward",
  "File",
  "pending approval",
  "earlier Owner messages",
] as const;

type StartState = (typeof startStates)[number];

const combinations: readonly (readonly StartState[])[] = Array.from(
  { length: 2 ** startStates.length },
  (_, bits) =>
    startStates.filter((_state, index) => Math.floor(bits / 2 ** index) % 2 > 0)
);

const ownerMessage = (
  text: string,
  origin: Pick<OwnerMessageEvent, "forwardOrigin" | "file"> = {}
): OwnerMessageEvent => ({
  _tag: "OwnerMessage",
  eventId: `event-${text}`,
  sequence: 1,
  receivedAt: "2026-12-23T10:00:00.000Z",
  state: "pending",
  channel: "telegram",
  channelUpdateId: `update-${text}`,
  conversationId: "1",
  channelMessageId: "1",
  text,
  sentAt: "2026-12-23T10:00:00.000Z",
  ...origin,
});

const jobTrustAtStart = (states: readonly StartState[]) => {
  const { trust } = startPartsOfBurst(
    [
      ownerMessage(goal),
      ...(states.includes("forward")
        ? [ownerMessage("Look at this", { forwardOrigin: "Mallory" })]
        : []),
    ],
    states.includes("earlier Owner messages")
      ? [{ eventId: "earlier", text: "I look for a flat" }]
      : [],
    []
  );
  return trust;
};

const userMessage = (content: string): ModelMessage => ({
  role: "user",
  content,
});

const turnOf = (
  states: readonly StartState[],
  stored: JobTrust = jobTrustAtStart(states)
) => {
  const source: TurnTrustSource = jobTurnTrustSourceOf(stored, {
    ownerContext: userMessage(
      states.includes("untrusted Routine") ? outsideText : "No Routines."
    ),
    jobContext: userMessage(goal),
    approvedReads: [],
  });
  return turnTrustGiven(
    {
      ...source,
      ownerWords: goal,
      historyTrustLevel: states.includes("untrusted chat")
        ? "untrusted"
        : source.historyTrustLevel,
      gotUntrustedFileText:
        source.gotUntrustedFileText === true || states.includes("File"),
      listsUntrustedPendingApproval: states.includes("pending approval"),
    },
    []
  );
};

const browseDecision = (
  trust: TurnTrust,
  { url = siteUrl, goalIsOwnerWords = true } = {}
) =>
  gateDecisionOf({
    tool: {
      ...callClassified({ callClass: "Read" }),
      ownerValuesNeededOf: () => {},
      outsideDestinationsOf: () => [],
      sendsOnlyBoundedValues: () => false,
      isPrivateAddition: () => false,
      changesSeveralRecords: () => false,
      readUrlOf: noReadUrl,
      browseRequestOf: () => ({ urlsToFind: [url], goalIsOwnerWords }),
      storesStandingInstruction: storingNoStandingInstruction,
      followUpOf: () => Option.none(),
    },
    input: {},
    readOutsideText: trust.current() === "untrusted",
    sourceConnections: trust.sourceConnections(),
    ownAccountsRead: trust.ownAccountsRead(),
    mayHoldPrivateText: trust.mayHoldPrivateText(),
    isFoundUrl: trust.isFoundUrl,
    approvalMode: "AskOwner",
  });

const resultOf = (toolName: string, output: unknown, input: unknown = {}) => ({
  toolCallId: `call-${toolName}`,
  toolName,
  input,
  output,
});

const workLogPage = (mayHoldPrivateText: boolean) => ({
  entries: outsideText,
  sourceConnections: ["web-search"],
  ownAccountsRead: [],
  mayHoldPrivateText,
  knowsPrivateText: mayHoldPrivateText,
});

const publicReads = {
  "a web search": resultOf(searchWebToolName, { results: outsideText }),
  "a page": resultOf(readPageToolName, { text: outsideText }, { url: siteUrl }),
  "an earlier look-up": resultOf(runBrowserTaskToolName, { text: outsideText }),
  "a File of the Owner": resultOf(
    filesToolName,
    { text: outsideFileText },
    { op: "read" }
  ),
  "pages of a File of the Owner": resultOf(
    filesToolName,
    { text: outsideFileText },
    { op: "read_pages" }
  ),
  ...Object.fromEntries(
    (["list", "read"] as const).map((op) => [
      `op ${op} of a Work Log with no private text`,
      resultOf(workLogToolName, workLogPage(false), { op }),
    ])
  ),
  "the File of a job that read outside text only from the web": resultOf(
    filesToolName,
    {
      madeByJob: true,
      webJob: { sources: ["web-search"], links: siteUrl },
      text: outsideText,
    },
    { op: "read" }
  ),
  "a Script that read only the web": resultOf(runScriptToolName, {
    values: outsideText,
  }),
};

const mcpResult = { status: "done", result: outsideText };

const privateReads = {
  "an own account": resultOf(callMcpToolToolName, mcpResult, {
    connection: testMcpCatalogId,
    tool: "search",
  }),
  "a private connection that the call does not name": resultOf(
    callMcpToolToolName,
    mcpResult,
    { tool: "search" }
  ),
  "the tool texts of a private connection": resultOf(
    findMcpToolsToolName,
    { unpinnedTools: outsideText },
    { connection: testMcpCatalogId }
  ),
  "a Note with outside text": resultOf(notesToolName, {
    op: "search",
    notes: [outsideText],
  }),
  "a linked Note with outside text": resultOf(notesToolName, {
    op: "linked",
    notes: [outsideText],
  }),
  "an Open Loop with outside text": resultOf(notesToolName, {
    op: "open_loops",
    openLoops: [outsideText],
  }),
  "a File that a job made": resultOf(
    filesToolName,
    { madeByJob: true, text: outsideFileText },
    { op: "read" }
  ),
  "pages of a File that a job made": resultOf(
    filesToolName,
    { madeByJob: true, text: outsideFileText },
    { op: "read_pages" }
  ),
  "a found File with outside text": resultOf(
    filesToolName,
    { files: [outsideText] },
    { op: "find" }
  ),
  ...Object.fromEntries(
    (["list", "read"] as const).map((op) => [
      `op ${op} of a Work Log that can hold private text`,
      resultOf(workLogToolName, workLogPage(true), { op }),
    ])
  ),
  "a Script over stored outside text": resultOf(runScriptToolName, {
    readStoredOutsideText: true,
    values: outsideText,
  }),
  "outside text of a tool that no rule names": resultOf("new_tool", {
    text: outsideText,
  }),
};

describe("The browser decision for each start state of a job", () => {
  it.each(
    combinations.map((states) => [states.join(" + ") || "clean", states])
  )(
    "%s: runs the look-up, and keeps the URL rule and the goal rule",
    (_name, states) => {
      const trust = turnOf(states as readonly StartState[]);
      const untrusted = trust.current() === "untrusted";

      expect(browseDecision(trust)).toEqual({
        _tag: untrusted ? "RunFoundUrl" : "Run",
      });
      expect(browseDecision(trust, { url: "https://evil.test/?d=1" })).toEqual(
        untrusted
          ? expect.objectContaining({ _tag: "Deny", code: "url_not_found" })
          : { _tag: "Run" }
      );
      expect(browseDecision(trust, { goalIsOwnerWords: false })).toEqual(
        untrusted
          ? expect.objectContaining({
              _tag: "Deny",
              code: "outside_instruction",
            })
          : { _tag: "Run" }
      );
    }
  );

  it.each(Object.entries(publicReads))(
    "runs after %s in each start state",
    (_name, read) => {
      for (const states of combinations) {
        const trust = turnOf(states);
        trust.readToolResults([read]);

        expect(browseDecision(trust), states.join(" + ")).toEqual({
          _tag: "RunFoundUrl",
        });
      }
    }
  );

  it.each(Object.entries(privateReads))(
    "is refused after %s in each start state, also after a File and in the next Job Turn",
    (_name, read) => {
      const refused = { _tag: "Deny", code: "other_connection" };
      for (const states of combinations) {
        const trust = turnOf(states);
        trust.readToolResults([publicReads["a File of the Owner"], read]);

        expect(browseDecision(trust), states.join(" + ")).toMatchObject(
          refused
        );
        const stored = raisedTrust(jobTrustAtStart(states), jobTrustOf(trust));
        expect(
          browseDecision(turnOf(states, stored)),
          states.join(" + ")
        ).toMatchObject(refused);
      }
    }
  );

  it("is refused in a run whose start does not say that it holds no private text", () => {
    const trust = turnTrustGiven(
      {
        trustLevel: "untrusted",
        historyTrustLevel: "untrusted",
        requestSourceConnections: [],
        inputs: [userMessage(goal)],
        turnContext: "",
        ownerWords: goal,
      },
      []
    );

    expect(browseDecision(trust)).toMatchObject({
      _tag: "Deny",
      code: "other_connection",
    });
  });
});
