export const listedNames = (names: readonly string[]) => names.join(" and ");

export const firstLookPromise =
  "Right after you connect it, I take a first look and tell you at most two things that matter. I only read.";

export const firstLookUnreadText = (names: readonly string[]) =>
  `I could not read ${listedNames(names)} this time, so I have nothing to tell you about it yet. Ask me to look again in a while.`;

export const firstLookFailureText = (names: readonly string[]) =>
  `My first look at ${listedNames(names)} did not finish. Ask me to look again in a while.`;

export const firstLookCostLimitText = (
  names: readonly string[],
  limitText: string
) => `I did not take a first look at ${listedNames(names)}. ${limitText}`;

export const firstLookFileName = (names: readonly string[]) =>
  `First look at ${listedNames(names)}`;

export const firstLookRequest = (names: readonly string[]) =>
  `Take the first look at ${listedNames(names)}.`;
