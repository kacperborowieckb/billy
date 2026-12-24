export const briefPrompt = [
  "Write the Brief for this morning.",
  "Cover, in this order: the Open Loops that are due today or overdue; the open Open Loops with no change for a long time; the Schedules of today; and one suggestion for what to do first.",
  "Say nothing about a part that has nothing in it. Keep the whole message short.",
].join(" ");

export const briefRunPrompt = `${briefPrompt} When the last messages of the chat give a reason to offer a page, make that offer the suggestion.`;
