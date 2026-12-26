export const briefPrompt = [
  "Write the Brief for this morning.",
  "Cover, in this order: the Open Loops that are due today or overdue; the open Open Loops with no change for a long time; the Schedules of today; and one suggestion for what to do first.",
  "Say nothing about a part that has nothing in it. Keep the whole message short.",
].join(" ");

const usualBriefRunPrompt = `${briefPrompt} When the last messages of the chat give a reason to offer a page, make that offer the suggestion.`;

export const briefRunPromptWith = (ownerContent: string | undefined) =>
  ownerContent === undefined
    ? usualBriefRunPrompt
    : `${usualBriefRunPrompt} The Owner said in their own words what they want in the Brief: ${JSON.stringify(ownerContent)}. Where their words differ from the text above, do what the Owner said.`;
