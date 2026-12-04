import { describe, expect, it } from "vitest";

import {
  briefFollowUpTopicOf,
  pendingConversationTopicsOf,
  pendingTopicsOf,
} from "../../src/onboarding/onboarding-state.ts";
import type { OnboardingFacts } from "../../src/onboarding/onboarding-state.ts";
import type { OnboardingTopic } from "../../src/onboarding/onboarding-topics.ts";

const factsWith = (parts: Partial<OnboardingFacts> = {}): OnboardingFacts => ({
  endedTopics: new Set(),
  askedTopics: new Set(),
  hasStoredTimeZone: false,
  hasStoredQuietHours: false,
  hasActiveBrief: false,
  ...parts,
});

const topics = (...names: OnboardingTopic[]) => new Set(names);

describe("the open Onboarding topics", () => {
  it("lists every topic for a new Owner and asks only rhythm in the conversation", () => {
    const facts = factsWith();

    expect(pendingTopicsOf(facts)).toEqual([
      "rhythm",
      "goals_habits",
      "services",
    ]);
    expect(pendingConversationTopicsOf(facts)).toEqual(["rhythm"]);
  });

  it("counts rhythm as ended when the time zone and the Quiet Hours are stored", () => {
    const facts = factsWith({
      hasStoredTimeZone: true,
      hasStoredQuietHours: true,
      hasActiveBrief: true,
    });

    expect(pendingTopicsOf(facts)).toEqual(["goals_habits", "services"]);
  });

  it("keeps rhythm open when only the time zone is stored", () => {
    expect(pendingTopicsOf(factsWith({ hasStoredTimeZone: true }))).toContain(
      "rhythm"
    );
  });

  it("counts a skipped or answered topic as ended", () => {
    const facts = factsWith({
      endedTopics: topics("rhythm", "goals_habits", "services"),
    });

    expect(pendingTopicsOf(facts)).toEqual([]);
  });
});

describe("the follow-up that the Brief asks", () => {
  it("asks nothing while rhythm is open", () => {
    expect(briefFollowUpTopicOf(factsWith({ hasActiveBrief: true }))).toBe(
      undefined
    );
  });

  it("asks goals_habits, then services, and never an asked or ended topic", () => {
    const rhythmEnded = topics("rhythm");

    expect(briefFollowUpTopicOf(factsWith({ endedTopics: rhythmEnded }))).toBe(
      "goals_habits"
    );
    expect(
      briefFollowUpTopicOf(
        factsWith({
          endedTopics: rhythmEnded,
          askedTopics: topics("goals_habits"),
        })
      )
    ).toBe("services");
    expect(
      briefFollowUpTopicOf(
        factsWith({
          endedTopics: topics("rhythm", "goals_habits"),
          askedTopics: topics("services"),
        })
      )
    ).toBe(undefined);
  });
});

describe("the follow-up topics when no Brief can ask them", () => {
  it("moves them to the conversation after rhythm ended and no Brief is active", () => {
    const facts = factsWith({ endedTopics: topics("rhythm") });

    expect(pendingConversationTopicsOf(facts)).toEqual([
      "goals_habits",
      "services",
    ]);
  });

  it("leaves them to the Brief when a Brief is active", () => {
    const facts = factsWith({
      endedTopics: topics("rhythm"),
      hasActiveBrief: true,
    });

    expect(pendingConversationTopicsOf(facts)).toEqual([]);
  });
});
