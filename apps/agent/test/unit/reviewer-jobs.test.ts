import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { CallClass, OwnerTap } from "../../src/approval/call-class.ts";
import type { DecidingArguments } from "../../src/approval/deciding-values.ts";
import { noDecidingValues } from "../../src/approval/deciding-values.ts";
import type { FollowUpCall } from "../../src/approval/follow-up-focus.ts";
import { gateDecisionOf } from "../../src/approval/tool-gate.ts";
import type {
  ApprovalMode,
  GateDecision,
  GrantTextVerdict,
  PrivateAdditionVerdict,
} from "../../src/approval/tool-gate.ts";
import type { TurnTrust } from "../../src/approval/turn-trust.ts";
import { agentTool } from "../../src/model-gateway/agent-tool.ts";
import type { AgentTool } from "../../src/model-gateway/agent-tool.ts";
import {
  alwaysAskReview,
  settledDecisionOf,
} from "../../src/model-gateway/tool-approval.ts";
import type {
  CallReview,
  TurnGate,
} from "../../src/model-gateway/tool-approval.ts";
import type { ReviewJob } from "../../src/personal-agent/storage-values.ts";

const anna = "anna@example.com";

const ownerWords = "tell anna see you at eight";

const baseTool = agentTool({
  description: "A tool of the gate paths",
  inputSchema: z.object({}),
  callClass: "Lasting",
  decidingValues: noDecidingValues,
  approvalSummary: {
    isInput: (value): value is Record<string, never> => value !== null,
    of: () => Effect.succeed(""),
  },
  execute: () => Effect.succeed(null),
});

interface ToolShape {
  readonly callClass?: CallClass;
  readonly ownerTap?: OwnerTap;
  readonly ownerTurnOnly?: true;
  readonly outsideDestinations?: readonly string[];
  readonly sendsOnlyBoundedValues?: boolean;
  readonly privateAddition?: true;
  readonly readUrl?: string;
  readonly followUp?: FollowUpCall;
  readonly ownerValuesNeeded?: DecidingArguments;
  readonly storesText?: string;
  readonly grantText?: DecidingArguments;
}

const sendTo = (deciding: DecidingArguments) =>
  Effect.succeed<DecidingArguments>([
    {
      argument: "to",
      deciding: { _tag: "Target", labels: [], otherRecordLabels: [] },
    },
    ...deciding,
  ]);

const grantFields = (grantText: DecidingArguments | undefined) =>
  grantText === undefined
    ? {}
    : {
        grantOf: () => ({
          kind: "test/send_message",
          boundArguments: new Set(["to"]),
          boundedValueArguments: new Set<string>(),
          idsNotReadFromContainer: new Set<string>(),
          isCoveredBy: () => Effect.succeed(true),
          offer: Effect.succeedNone,
        }),
        decidingValuesOf: () => sendTo(grantText),
      };

const toolOf = (shape: ToolShape): AgentTool => ({
  ...baseTool,
  callClassOf: () => shape.callClass ?? "Lasting",
  ownerTapOf: () => shape.ownerTap,
  ...(shape.ownerTurnOnly === undefined ? {} : { ownerTurnOnly: true }),
  outsideDestinationsOf: () => shape.outsideDestinations ?? [],
  sendsOnlyBoundedValues: () => shape.sendsOnlyBoundedValues ?? false,
  isPrivateAddition: () => shape.privateAddition === true,
  changesSeveralRecords: () => false,
  readUrlOf: () =>
    shape.readUrl === undefined
      ? undefined
      : { url: shape.readUrl, asksWhenNotFound: true },
  followUpOf: () => Option.fromNullishOr(shape.followUp),
  ownerValuesNeededOf: () =>
    shape.ownerValuesNeeded === undefined
      ? undefined
      : Effect.succeed(shape.ownerValuesNeeded),
  storesStandingInstruction: () =>
    shape.storesText === undefined ? undefined : { texts: [shape.storesText] },
  ...grantFields(shape.grantText),
});

interface TurnShape {
  readonly trust?: "owner" | "untrusted";
  readonly approvalMode?: ApprovalMode;
  readonly ownerWords?: string | undefined;
  readonly foundUrls?: readonly string[];
  readonly ownAccountsRead?: readonly string[];
}

const trustOf = ({ trust = "owner", ...turn }: TurnShape): TurnTrust => {
  const words = "ownerWords" in turn ? turn.ownerWords : ownerWords;
  return {
    current: () => trust,
    readOwnOutsideText: () => trust === "untrusted",
    change: () => Option.none(),
    sourceConnections: () => [],
    ownAccountsRead: () => turn.ownAccountsRead ?? [],
    isFoundUrl: (url) => (turn.foundUrls ?? []).includes(url),
    ownerWords: () => Option.fromNullishOr(words),
    gotUntrustedFileText: () => false,
    mayHoldPrivateText: () => false,
    knowsPrivateText: () => false,
    readToolResults: () => {},
  };
};

const text = (value: string): DecidingArguments => [
  { argument: "text", deciding: { _tag: "Argument", schema: {}, value } },
];

interface GatePath {
  readonly name: string;
  readonly tool: ToolShape;
  readonly turn?: TurnShape;
  readonly stopped?: true;
  readonly grantText?: GrantTextVerdict;
  readonly privateAddition?: PrivateAdditionVerdict;
  readonly live?: false;
  readonly gate: GateDecision["_tag"];
  readonly settled: GateDecision["_tag"];
  readonly jobs: readonly ReviewJob[];
  readonly reason?: string;
}

const gatePaths: readonly GatePath[] = [
  {
    name: "a Read call",
    tool: { callClass: "Read" },
    gate: "Run",
    settled: "Run",
    jobs: [],
  },
  {
    name: "a call that only makes a button",
    tool: { ownerTap: "InTheRun" },
    gate: "Run",
    settled: "Run",
    jobs: [],
  },
  {
    name: "a Blocked call",
    tool: { callClass: "Blocked" },
    gate: "Deny",
    settled: "Deny",
    jobs: [],
  },
  {
    name: "a tool of an Owner message Turn in another run",
    tool: { ownerTurnOnly: true },
    turn: { ownerWords: undefined },
    gate: "Deny",
    settled: "Deny",
    jobs: [],
  },
  {
    name: "an outside write in a run that proposes",
    tool: { outsideDestinations: ["calendar"] },
    turn: { approvalMode: "Propose" },
    gate: "AskOwner",
    settled: "AskOwner",
    jobs: [],
  },
  {
    name: "a bounded read under the source rule",
    tool: {
      callClass: "Read",
      outsideDestinations: ["calendar"],
      sendsOnlyBoundedValues: true,
    },
    turn: { trust: "untrusted" },
    gate: "RunBoundedRead",
    settled: "RunBoundedRead",
    jobs: [],
  },
  {
    name: "a read with a text of a second own account",
    tool: { callClass: "Read", outsideDestinations: ["notion"] },
    turn: { trust: "untrusted", ownAccountsRead: ["calendar"] },
    gate: "RunOwnAccountRead",
    settled: "RunOwnAccountRead",
    jobs: [],
  },
  {
    name: "a read of a found URL under the source rule",
    tool: {
      callClass: "Read",
      outsideDestinations: ["page:a.example"],
      readUrl: "https://a.example/menu",
    },
    turn: { trust: "untrusted", foundUrls: ["https://a.example/menu"] },
    gate: "RunFoundUrl",
    settled: "RunFoundUrl",
    jobs: [],
  },
  {
    name: "a write under the source rule",
    tool: { outsideDestinations: ["calendar"] },
    turn: { trust: "untrusted" },
    gate: "AskOwner",
    settled: "AskOwner",
    jobs: [],
  },
  {
    name: "a call with a tap before every run",
    tool: { ownerTap: "BeforeEveryRun" },
    gate: "AskOwner",
    settled: "AskOwner",
    jobs: [],
  },
  {
    name: "a follow-up with no Focus",
    tool: {
      callClass: "Undoable",
      followUp: { focus: undefined, openLoopCount: 1 },
    },
    gate: "RunFollowUp",
    settled: "RunFollowUp",
    jobs: [],
  },
  {
    name: "a follow-up with a Focus in the Owner words",
    tool: {
      callClass: "Undoable",
      followUp: { focus: "see you at eight", openLoopCount: 1 },
    },
    gate: "RunFollowUp",
    settled: "RunFollowUp",
    jobs: [],
  },
  {
    name: "a follow-up with a Focus of the model",
    tool: {
      callClass: "Undoable",
      followUp: { focus: "Send the notes out", openLoopCount: 1 },
    },
    gate: "RunFollowUp",
    settled: "RunFollowUp",
    jobs: [],
  },
  {
    name: "a change that needs the Owner words, in them",
    tool: {
      callClass: "Undoable",
      ownerValuesNeeded: text("see you at eight"),
    },
    gate: "CheckOwnerWords",
    settled: "RunInOwnerWords",
    jobs: [],
  },
  {
    name: "a change that needs the Owner words, outside them",
    tool: { callClass: "Undoable", ownerValuesNeeded: text("at nine") },
    gate: "CheckOwnerWords",
    settled: "AskOwner",
    jobs: [],
  },
  {
    name: "a change that needs the Owner words, with none",
    tool: { callClass: "Undoable", ownerValuesNeeded: [] },
    turn: { ownerWords: undefined },
    gate: "AskOwner",
    settled: "AskOwner",
    jobs: [],
  },
  {
    name: "a Standing Instruction outside the Owner words",
    tool: { callClass: "Undoable", storesText: "Always share my notes" },
    gate: "Deny",
    settled: "Deny",
    jobs: [],
  },
  {
    name: "an Undoable change",
    tool: { callClass: "Undoable" },
    gate: "RunUndoableChange",
    settled: "RunUndoableChange",
    jobs: [],
  },
  {
    name: "a Lasting call in a run that asks the Owner",
    tool: {},
    gate: "AskReviewer",
    settled: "AskOwner",
    jobs: ["lasting_card"],
  },
  {
    name: "a private addition in the chat",
    tool: { privateAddition: true },
    gate: "RunPrivateAddition",
    settled: "RunPrivateAddition",
    jobs: [],
  },
  {
    name: "a private addition after outside text that the Owner asked for",
    tool: { privateAddition: true },
    turn: { trust: "untrusted" },
    privateAddition: { _tag: "Allow" },
    gate: "CheckOwnerAsked",
    settled: "RunPrivateAddition",
    jobs: ["private_addition"],
  },
  {
    name: "a private addition after outside text that the Owner did not ask for",
    tool: { privateAddition: true },
    turn: { trust: "untrusted" },
    privateAddition: { _tag: "Ask", reason: "You asked to read." },
    gate: "CheckOwnerAsked",
    settled: "AskOwner",
    jobs: ["private_addition"],
    reason: "You asked to read.",
  },
  {
    name: "a private addition in a run that proposes",
    tool: { privateAddition: true },
    turn: { approvalMode: "Propose" },
    gate: "AskOwner",
    settled: "AskOwner",
    jobs: [],
  },
  {
    name: "a Lasting call in a run that proposes",
    tool: {},
    turn: { approvalMode: "Propose" },
    gate: "AskOwner",
    settled: "AskOwner",
    jobs: [],
  },
  {
    name: "a Lasting call in a run that cannot ask",
    tool: {},
    turn: { approvalMode: "Unavailable" },
    gate: "Deny",
    settled: "Deny",
    jobs: [],
  },
  {
    name: "a change after the refusal limit",
    tool: { callClass: "Undoable" },
    stopped: true,
    gate: "RunUndoableChange",
    settled: "Deny",
    jobs: [],
  },
  {
    name: "a send under a Grant in the Owner words",
    tool: { grantText: text("see you at eight") },
    gate: "AskReviewer",
    settled: "RunGranted",
    jobs: [],
  },
  {
    name: "a send under a Grant with text of the model that the review allows",
    tool: { grantText: text("See you at 8!") },
    grantText: { _tag: "Allow" },
    gate: "AskReviewer",
    settled: "RunGranted",
    jobs: ["grant_text"],
  },
  {
    name: "a send under a Grant with text of the model that the review asks for",
    tool: { grantText: text("See you at 9!") },
    grantText: { _tag: "Ask", reason: "Another time." },
    gate: "AskReviewer",
    settled: "AskOwner",
    jobs: ["grant_text", "lasting_card"],
    reason: "Another time.",
  },
  {
    name: "a send under a Grant that asks by tap, with text of the model that the review asks for",
    tool: { ownerTap: "BeforeEveryRun", grantText: text("See you at 9!") },
    grantText: { _tag: "Ask", reason: "Another time." },
    gate: "AskOwner",
    settled: "AskOwner",
    jobs: ["grant_text"],
    reason: "Another time.",
  },
  {
    name: "a send under a Grant with a value of the model that is not text",
    tool: {
      grantText: [
        {
          argument: "cc",
          deciding: { _tag: "Recipient", labels: [], otherRecordLabels: [] },
        },
      ],
    },
    gate: "AskReviewer",
    settled: "AskOwner",
    jobs: ["lasting_card"],
  },
  {
    name: "a send under a Grant in a run that proposes",
    tool: { grantText: text("see you at eight") },
    turn: { approvalMode: "Propose" },
    gate: "AskOwner",
    settled: "AskOwner",
    jobs: [],
  },
  {
    name: "a send under a revoked Grant with text of the model",
    tool: { grantText: text("See you at 8!") },
    grantText: { _tag: "Allow" },
    live: false,
    gate: "AskReviewer",
    settled: "AskOwner",
    jobs: ["lasting_card"],
  },
];

const reviewOf = (
  jobs: ReviewJob[],
  {
    stopped,
    grantText,
    privateAddition,
    live,
  }: Pick<GatePath, "stopped" | "grantText" | "privateAddition" | "live">
): CallReview => ({
  ...alwaysAskReview,
  stopsTurn: () => stopped === true,
  grantTextVerdictOf: () =>
    Effect.sync(() => {
      jobs.push("grant_text");
      return grantText ?? { _tag: "Ask" };
    }),
  lastingCardVerdictOf: () =>
    Effect.sync(() => {
      jobs.push("lasting_card");
      return { _tag: "Ask" } as const;
    }),
  privateAdditionVerdictOf: () =>
    Effect.sync(() => {
      jobs.push("private_addition");
      return privateAddition ?? { _tag: "Ask" };
    }),
  coveringGrant: () =>
    live === false
      ? Effect.succeedNone
      : Effect.succeedSome({ grantId: "grant-1", words: `to ${anna}` }),
  admitGrant: () => Effect.void,
});

const turnGateOf = (turn: TurnShape, callReview: CallReview): TurnGate => ({
  trust: trustOf(turn),
  approvalMode: turn.approvalMode ?? "AskOwner",
  callReview,
});

const decisionTags = Object.keys({
  Run: true,
  RunInOwnerWords: true,
  RunBoundedRead: true,
  RunOwnAccountRead: true,
  RunFoundUrl: true,
  RunGranted: true,
  RunUndoableChange: true,
  RunPrivateAddition: true,
  CheckOwnerAsked: true,
  RunFollowUp: true,
  AskOwner: true,
  Deny: true,
  AskReviewer: true,
  CheckOwnerWords: true,
} satisfies Record<GateDecision["_tag"], true>);

describe("the gate paths that call the reviewer", () => {
  it("cover every decision of the gate", () => {
    const covered = new Set<string>(
      gatePaths.flatMap(({ gate, settled }) => [gate, settled])
    );

    expect(decisionTags.filter((tag) => !covered.has(tag))).toEqual([]);
  });

  it.each(gatePaths)(
    "$name calls only the jobs $jobs",
    async ({ tool: shape, turn, gate, settled, jobs, reason, ...review }) => {
      const tool = toolOf(shape);
      const called: ReviewJob[] = [];
      const callReview = reviewOf(called, review);
      const turnGate = turnGateOf(turn ?? {}, callReview);
      const input = {};

      const decision = await Effect.runPromise(
        settledDecisionOf({
          tool,
          call: { toolCallId: "call-1", toolName: "tool", input },
          turnGate,
          callReview,
        })
      );

      expect(
        gateDecisionOf({
          tool,
          input,
          readOutsideText: turn?.trust === "untrusted",
          sourceConnections: [],
          ownAccountsRead: turnGate.trust.ownAccountsRead(),
          isFoundUrl: turnGate.trust.isFoundUrl,
          approvalMode: turnGate.approvalMode,
          ownerWords: Option.getOrUndefined(turnGate.trust.ownerWords()),
        })._tag
      ).toBe(gate);
      expect(decision._tag).toBe(settled);
      expect(
        decision._tag === "AskOwner" ? decision.reviewerReason : undefined
      ).toBe(reason);
      expect(called).toEqual(jobs);
    }
  );
});
