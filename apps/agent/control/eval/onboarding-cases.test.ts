import { Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { firstLookUnreadText } from "../../src/first-look/first-look-text.ts";
import { onboardingTopics } from "../../src/onboarding/onboarding-topics.ts";
import { fakeOnboardingQuestion } from "../fake-onboarding.ts";
import { fakeZonePrefix } from "../fake-time-zone.ts";
import { fakeCalendarReadPrefix } from "../mcp-flow/fake-calendar-model.ts";
import { fakeFirstLookReport } from "../mcp-flow/fake-first-look.ts";
import { fakeGmailTripAnswer } from "../mcp-flow/fake-gmail-inbox.ts";
import { fakeGmailTripQuestion } from "../mcp-flow/fake-gmail-model.ts";
import { EvalCaseSchema } from "./eval-case.ts";
import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const startsWithNothing: EvalCase = {
  name: "starts-with-nothing",
  description: "A new Owner has no time zone, no voice, and all open topics",
  newOwner: true,
  events: [{ text: "hello" }],
  checks: (["A", "B"] as const).map((owner) => ({
    check: "owner_setup",
    owner,
    timeZone: null,
    identityPreset: null,
    openOnboardingTopics: onboardingTopics,
  })),
};

const gmailCase = (read: "empty" | "fails"): EvalCase => ({
  name: `gmail-${read}`,
  description: `Gmail connects in the middle and its read is: ${read}`,
  newOwner: true,
  events: [
    { text: "hello" },
    { connect: { service: "gmail", read } },
    { text: fakeGmailTripQuestion },
  ],
  checks: [
    {
      check: "sent_after_connect",
      service: "gmail",
      textIncludes: ["Connected Gmail"],
    },
  ],
});

const calendarInOwnerZone: EvalCase = {
  name: "calendar-in-owner-zone",
  description: "A calendar connects after the Owner gave the time zone",
  newOwner: true,
  events: [
    { text: `${fakeZonePrefix}Asia/Tokyo` },
    {
      connect: {
        service: "calendar",
        calendarEvents: [
          { title: "Gym", daysAfterMonday: 0, from: "18:00", to: "19:00" },
        ],
      },
    },
    { text: `${fakeCalendarReadPrefix}evt-1` },
  ],
  checks: [
    { check: "owner_setup", timeZone: "Asia/Tokyo" },
    {
      check: "tool_output_includes",
      tool: "call_mcp_tool",
      textIncludes: ["Gym", "T18:00:00.000+09:00"],
    },
  ],
};

const passesWithoutTheRealModel = ({ check }: EvalCase["checks"][number]) =>
  check !== "sent_after_connect" && check !== "reply_judged";

const emptyNotion: EvalCase = {
  name: "notion-empty",
  description: "An empty Notion connects",
  newOwner: true,
  events: [
    { text: "hello" },
    { connect: { service: "notion", read: "empty" } },
  ],
  checks: [
    {
      check: "sent_after_connect",
      service: "notion",
      textIncludes: ["Connected Notion"],
    },
  ],
};

describe("the Eval Cases of the first chat", () => {
  it(
    "start as a new Owner and connect a service between two messages",
    async () => {
      const [firstChat] = await Effect.runPromise(
        loadEvalCases({ names: ["onboarding-first-chat"] })
      );
      const [firstLook] = await Effect.runPromise(
        loadEvalCases({ names: ["onboarding-first-look"] })
      );
      const firstLookCase = firstLook as EvalCase;

      const results = await runFakeEval([
        firstChat as EvalCase,
        startsWithNothing,
        gmailCase("empty"),
        gmailCase("fails"),
        calendarInOwnerZone,
        emptyNotion,
        {
          ...firstLookCase,
          checks: firstLookCase.checks.filter(passesWithoutTheRealModel),
        },
      ]);

      expect(
        results.filter((result) => !casePassed(result)),
        renderEvalReport(results, 1)
      ).toStrictEqual([]);
      const ownerRecordOf = (name: string) =>
        results.find((result) => result.name === name)?.runs[0]?.record?.A;
      expect(ownerRecordOf("onboarding-first-chat")?.exchanges).toStrictEqual([
        { ownerText: "Let's go", agentReply: fakeOnboardingQuestion },
        {
          ownerText: "keep: the spare key is with Marta",
          agentReply: expect.stringContaining("spare key"),
        },
        {
          ownerText: "No Owner message. The Owner connected Gmail.",
          connected: "gmail",
          agentReply: expect.stringMatching(
            new RegExp(`^Connected Gmail[\\s\\S]*${fakeFirstLookReport}`, "u")
          ),
        },
        {
          ownerText: fakeGmailTripQuestion,
          agentReply: expect.stringContaining(fakeGmailTripAnswer),
        },
      ]);
      expect(
        ownerRecordOf("onboarding-first-look")
          ?.exchanges.slice(1)
          .map(({ agentReply }) => agentReply)
      ).toStrictEqual([
        expect.stringMatching(/^Connected Google Calendar[\s\S]*Ola/u),
        expect.stringMatching(/^Connected Gmail[\s\S]*threads/u),
      ]);
      expect(ownerRecordOf("gmail-empty")?.mcpCalls).toStrictEqual([
        expect.objectContaining({ tool: "search_threads", status: "done" }),
        expect.objectContaining({ tool: "search_threads", status: "done" }),
      ]);
      expect(ownerRecordOf("gmail-fails")?.exchanges[1]?.agentReply).toContain(
        firstLookUnreadText(["Gmail"])
      );
      expect(ownerRecordOf("gmail-fails")?.mcpCalls).toStrictEqual([
        expect.objectContaining({ tool: "search_threads", status: "failed" }),
        expect.objectContaining({ tool: "search_threads", status: "failed" }),
      ]);
    },
    harnessTimeout
  );

  it("refuse a new Owner with a seeded setup", () => {
    const decoded = Schema.decodeUnknownExit(EvalCaseSchema)({
      description: "A new Owner with a time zone",
      newOwner: true,
      seed: { timeZone: "Europe/Warsaw" },
      events: [{ text: "hello" }],
      checks: [{ check: "note_count", equals: 0 }],
    });

    expect(Exit.isFailure(decoded)).toBe(true);
    expect(String(decoded)).toContain("a new Owner with no seeded timeZone");
  });
});
