import type { Mood } from "@repo/pen-billy/acts";

import type { CardContent } from "./card";

export type Line =
  | { from: "time"; words: string }
  | { from: "you"; words: string }
  | { from: "billy"; words: string }
  | ({ from: "card" } & CardContent);

export interface Conversation {
  name: string;
  note: string;
  place: number;
  ending: Mood;
  lines: readonly Line[];
}

const minutes = (value: number) => `${value} min`;
const euros = (value: number) => `€${value}`;

export const conversations: readonly Conversation[] = [
  {
    name: "Writes to you first",
    note: "You do not have to ask.",
    place: 0.86,
    ending: "hop",
    lines: [
      { from: "time", words: "Today 7:30" },
      {
        from: "billy",
        words: "It rains from five today. Your run fits at noon.",
      },
      {
        from: "card",
        title: "Your day",
        blocks: [
          {
            kind: "rows",
            rows: [
              { lead: "9:00", name: "Team call" },
              { lead: "15:30", name: "Dentist" },
              {
                lead: "17:00",
                name: "Run",
                movesTo: { lead: "12:00", place: 1 },
              },
              { lead: "19:00", name: "Dinner with Anna" },
            ],
          },
        ],
        ask: {
          yes: "Move my run",
          doing: "Moving",
          done: "Moved to noon",
          no: "Keep it",
          otherwise: "Okay. Take a jacket.",
        },
      },
      {
        from: "billy",
        words: "Leave for the dentist at three. There is traffic.",
      },
    ],
  },
  {
    name: "Does the work for you",
    note: "He finds it. You say yes.",
    place: 0.3,
    ending: "hop",
    lines: [
      { from: "you", words: "A weekend at the lake for four, under €400" },
      { from: "billy", words: "All four of you are free on Saturday." },
      {
        from: "card",
        title: "Your weekend",
        blocks: [
          {
            kind: "choice",
            options: [
              {
                name: "House by the water",
                value: "€262",
                action: "Book for €358",
              },
              {
                name: "Cabin",
                note: "Over €400",
                value: "€340",
                action: "Book for €436",
              },
            ],
          },
          {
            kind: "rows",
            rows: [{ lead: "8:05", name: "Train, four seats", value: "€96" }],
          },
        ],
        ask: {
          yes: "Book for €358",
          doing: "Booking",
          done: "Booked",
          no: "Not yet",
          otherwise: "Okay. I will ask you again tonight.",
        },
      },
      { from: "billy", words: "The tickets are in your mail." },
    ],
  },
  {
    name: "Remembers what you said",
    note: "Say it once. He brings it back.",
    place: 0.7,
    ending: "proud",
    lines: [
      { from: "you", words: "Anna loves yellow tulips" },
      { from: "billy", words: "Good to know. I will remember it." },
      { from: "time", words: "Three weeks later" },
      {
        from: "billy",
        words: "Anna has her birthday on Friday. She loves yellow tulips.",
      },
      {
        from: "card",
        title: "For Anna",
        blocks: [
          {
            kind: "choice",
            options: [
              { name: "Yellow tulips", value: "€28", action: "Send for €28" },
              {
                name: "Tulips and a card",
                value: "€32",
                action: "Send for €32",
              },
            ],
          },
        ],
        ask: {
          yes: "Send for €28",
          doing: "Ordering",
          done: "They arrive on Friday",
          no: "Not now",
          otherwise: "Okay. Then I only remind you to call.",
        },
      },
    ],
  },
  {
    name: "Keeps your habits going",
    note: "One tap, and he keeps count.",
    place: 0.14,
    ending: "hop",
    lines: [
      { from: "time", words: "Friday 18:30" },
      { from: "billy", words: "Did you run today?" },
      {
        from: "card",
        title: "Your runs this week",
        blocks: [
          {
            kind: "facts",
            facts: [
              { value: "2 of 3", becomes: "3 of 3", label: "runs" },
              { value: "55 min", becomes: "90 min", label: "in total" },
            ],
          },
          {
            kind: "bars",
            unit: minutes,
            shown: 2,
            shownNext: 4,
            bars: [
              { name: "Mon", value: 30 },
              { name: "Tue", value: 0 },
              { name: "Wed", value: 25 },
              { name: "Thu", value: 0 },
              { name: "Fri", value: 35, isComing: true },
            ],
          },
        ],
        ask: {
          yes: "Yes, I ran",
          doing: "Counting",
          done: "That was the plan",
          no: "Not today",
          otherwise: "Okay. Tomorrow is free until ten.",
        },
      },
      { from: "billy", words: "That is the third good week in a row." },
    ],
  },
  {
    name: "Looks until it is there",
    note: "Every day, so you can forget it.",
    place: 0.56,
    ending: "proud",
    lines: [
      { from: "you", words: "Get me the earliest passport appointment" },
      {
        from: "billy",
        words: "Nothing is free now. I will look every morning.",
      },
      { from: "time", words: "Nine days later" },
      { from: "billy", words: "Somebody cancelled. Now you can pick." },
      {
        from: "card",
        title: "Free times",
        blocks: [
          {
            kind: "choice",
            options: [
              {
                name: "Tuesday",
                note: "Earliest",
                value: "8:20",
                action: "Take Tuesday, 8:20",
              },
              {
                name: "Tuesday",
                value: "11:40",
                action: "Take Tuesday, 11:40",
              },
              {
                name: "Thursday",
                value: "9:00",
                action: "Take Thursday, 9:00",
              },
            ],
          },
        ],
        ask: {
          yes: "Take Tuesday, 8:20",
          doing: "Taking it",
          done: "It is yours",
          no: "None",
          otherwise: "Okay. I will keep looking.",
        },
      },
      { from: "billy", words: "It is in your calendar. Bring one photo." },
    ],
  },
  {
    name: "Shows what you need to see",
    note: "A view made for your question.",
    place: 0.92,
    ending: "hello",
    lines: [
      { from: "you", words: "Where does my money go?" },
      {
        from: "card",
        title: "December so far",
        blocks: [
          {
            kind: "facts",
            facts: [
              { value: "€1240", label: "spent" },
              { value: "€310", label: "left" },
            ],
          },
          {
            kind: "bars",
            unit: euros,
            shown: 0,
            shownNext: 2,
            bars: [
              { name: "Home", value: 620 },
              { name: "Food", value: 340 },
              { name: "Fun", value: 180 },
              { name: "Travel", value: 100 },
            ],
          },
        ],
      },
      { from: "billy", words: "You spent €60 less on fun than in November." },
    ],
  },
];
