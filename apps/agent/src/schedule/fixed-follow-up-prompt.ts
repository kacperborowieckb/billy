export const fixedFollowUpPrompt = (openLoopIds: readonly string[]) =>
  `Check on these Open Loops and tell the Owner what is still open: ${[...new Set(openLoopIds)].toSorted().join(", ")}.`;

const singleLine = (text: string) => text.replaceAll(/\s+/gu, " ").trim();

export const followUpPromptWithFocus = (
  openLoopIds: readonly string[],
  focus: string
) => `${fixedFollowUpPrompt(openLoopIds)} Focus: ${singleLine(focus)}`;
