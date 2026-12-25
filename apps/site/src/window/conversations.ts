import type { Mood } from "../billy/acts";

export interface Page {
  from: "page";
  address: string;
  items: readonly (readonly [name: string, note: string])[];
  chosen: readonly number[];
  button: string;
  done: string;
  isApproved: boolean;
}

export type Line =
  | { from: "time"; words: string }
  | { from: "you"; words: string }
  | { from: "billy"; words: string }
  | { from: "choices"; words: readonly string[]; picked: number }
  | { from: "approval" }
  | Page;

export interface Conversation {
  name: string;
  note: string;
  place: number;
  ending: Mood;
  lines: readonly Line[];
}

export const conversations: readonly Conversation[] = [
  {
    name: "Books the whole trip",
    note: "He finds it, checks it, books it.",
    place: 0.86,
    ending: "hop",
    lines: [
      { from: "you", words: "A weekend at the lake for four, under €400" },
      {
        from: "page",
        address: "trains and houses",
        items: [
          ["Train, Saturday 8:05", "€96"],
          ["Cabin in the woods", "€340"],
          ["House by the water", "€262"],
        ],
        chosen: [0, 2],
        button: "Book for €358",
        done: "Booked",
        isApproved: false,
      },
      { from: "billy", words: "All four of you are free then. Book it?" },
      { from: "choices", words: ["Book it", "Change it"], picked: 0 },
      { from: "approval" },
      { from: "billy", words: "Booked. The tickets are in your mail." },
    ],
  },
  {
    name: "Sees what you would miss",
    note: "He reads the mail, then fixes it.",
    place: 0.3,
    ending: "proud",
    lines: [
      { from: "time", words: "Today 8:00" },
      {
        from: "billy",
        words:
          "Your car insurance goes up to €640 on Friday. I found the same cover for €490.",
      },
      { from: "choices", words: ["Switch me", "Keep it"], picked: 0 },
      {
        from: "page",
        address: "insurance offers",
        items: [
          ["Your old one", "€640"],
          ["Less cover", "€455"],
          ["Same cover", "€490"],
        ],
        chosen: [2],
        button: "Switch",
        done: "Switched",
        isApproved: true,
      },
      { from: "billy", words: "You save €150 a year. Nothing else changes." },
    ],
  },
  {
    name: "Gets your money back",
    note: "He sends the claim for you.",
    place: 0.7,
    ending: "hop",
    lines: [
      { from: "time", words: "Sunday 21:40" },
      {
        from: "billy",
        words:
          "Your train was 70 minutes late. They owe you €24. Shall I claim it?",
      },
      { from: "choices", words: ["Claim it", "Leave it"], picked: 0 },
      {
        from: "page",
        address: "your train trips",
        items: [
          ["Friday, 7:40", "On time"],
          ["Sunday, 18:05", "70 min late"],
        ],
        chosen: [1],
        button: "Claim €24",
        done: "Claimed",
        isApproved: true,
      },
      { from: "time", words: "Two weeks later" },
      { from: "billy", words: "They said yes. The €24 is on its way." },
    ],
  },
  {
    name: "Keeps trying until it works",
    note: "He looks every day, then takes it.",
    place: 0.14,
    ending: "proud",
    lines: [
      { from: "you", words: "Get me the earliest passport appointment" },
      {
        from: "billy",
        words: "Nothing is free now. I will try again every morning.",
      },
      { from: "time", words: "Nine days later" },
      {
        from: "page",
        address: "passport office",
        items: [
          ["Monday", "Full"],
          ["Tuesday, 8:20", "Free"],
          ["Wednesday", "Full"],
        ],
        chosen: [1],
        button: "Take it",
        done: "Taken",
        isApproved: true,
      },
      {
        from: "billy",
        words:
          "Somebody cancelled, so I took Tuesday at 8:20. Bring one photo.",
      },
    ],
  },
  {
    name: "Does the weekly shop",
    note: "He fills the basket, you say yes.",
    place: 0.56,
    ending: "hop",
    lines: [
      { from: "you", words: "The usual shop, and something for pancakes" },
      {
        from: "page",
        address: "grocery shop",
        items: [
          ["Your usual", "14 things"],
          ["Milk, eggs, syrup", "Pancakes"],
          ["Flour", "You have some"],
        ],
        chosen: [0, 1],
        button: "Order for €62",
        done: "Ordered",
        isApproved: false,
      },
      {
        from: "billy",
        words: "€62. You bought flour last week, so I left it out.",
      },
      { from: "choices", words: ["Order it", "Show me"], picked: 0 },
      { from: "approval" },
      { from: "billy", words: "I will remind you to be home at seven." },
    ],
  },
  {
    name: "Reminds you at a good time",
    note: "Not at noon. When you are free.",
    place: 0.92,
    ending: "hello",
    lines: [
      { from: "you", words: "Remind me to call Mum today" },
      { from: "billy", words: "I will wait until your last meeting ends." },
      { from: "time", words: "Today 17:10" },
      { from: "billy", words: "You are free now. Good time to call Mum." },
      {
        from: "billy",
        words: "Her birthday is on Friday. Shall I send tulips again, for €28?",
      },
      { from: "choices", words: ["Yes, please", "Not now"], picked: 0 },
      {
        from: "page",
        address: "flower shop",
        items: [
          ["Red roses", "€35"],
          ["White tulips", "€28"],
          ["Daisies", "€19"],
        ],
        chosen: [1],
        button: "Send on Friday",
        done: "Ordered for Friday",
        isApproved: true,
      },
    ],
  },
];
