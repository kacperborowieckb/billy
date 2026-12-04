export const fakeOnboardingSkipPrefix = "onboarding skip: ";

export const isFakeOnboardingSkip = (ownerText: string) =>
  ownerText.startsWith(fakeOnboardingSkipPrefix);

export const fakeOnboardingSkipMessage = (
  ownerText: string,
  toolResult: string | undefined
) =>
  toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-onboarding-1",
            type: "function",
            function: {
              name: "end_onboarding_topic",
              arguments: JSON.stringify({
                topic: ownerText.slice(fakeOnboardingSkipPrefix.length),
                outcome: "skipped",
              }),
            },
          },
        ],
      }
    : { role: "assistant", content: "Onboarding topic skipped" };
