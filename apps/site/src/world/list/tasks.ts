export interface Task {
  id?: string;
  ask: string;
  result: string;
  note: string;
  owner?: "asks" | "you";
}

export const tasks: readonly Task[] = [
  {
    ask: "Get a later train",
    result: "8:26, window seat",
    note: "The 8:12 was cancelled. He moved you before you woke up.",
  },
  {
    ask: "Chase the refund",
    result: "€89 back on Friday",
    note: "The blender broke after a month. No forms for you.",
  },
  {
    ask: "Read the school email",
    result: "Two dates, one signature",
    note: "900 words, short. The dates are in your calendar.",
  },
  {
    ask: "Call the clinic",
    result: "Tuesday, 9:00",
    note: "He waited 38 minutes on hold.",
  },
  {
    ask: "Fix the car insurance",
    result: "€174 less a year",
    note: "Same cover, after one long call.",
  },
  {
    id: "yes",
    ask: "Cancel the gym",
    result: "€29 back every month",
    note: "Anything with your money waits for your yes.",
    owner: "asks",
  },
  {
    ask: "Call Dad",
    result: "This one is yours",
    note: "He kept the evening free for it.",
    owner: "you",
  },
];
