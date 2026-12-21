import { receipt } from "../scripts/markup";
import type { Step } from "../scripts/markup";

export type Place = "river" | "lake" | "meadow" | "pines";

export interface Talk {
  id: string;
  place: Place;
  label: string;
  ask: string;
  title: string;
  line: string;
  clock: string;
  opening: readonly Step[];
  script: readonly Step[];
}

export const talks: readonly Talk[] = [
  {
    id: "morning",
    place: "river",
    label: "Morning",
    ask: "sort my train",
    title: "Billy writes first.",
    line: "Your train was cancelled at 6:31. At 6:34 it was no longer your problem.",
    clock: "6:40",
    opening: [
      { stamp: "Yesterday 21:30" },
      { you: "Early meeting tomorrow. Don’t let me be late" },
      { him: "I will watch your train. Sleep well." },
      { stamp: "Today 6:40" },
    ],
    script: [
      {
        him: {
          text: "Good morning. Your 8:12 is cancelled, so you are on the 8:26 now. Window seat, same price.",
          rich: receipt([
            { title: "Saw the cancellation", note: "6:31" },
            { title: "Changed your seat", note: "6:33" },
            { title: "Told Ola", note: "Ten minutes late" },
          ]),
        },
        after: 1300,
      },
      { open: true, after: 900 },
      { you: "You are the best. Anything else?" },
      { typing: 800 },
      { him: "Rain after 15:00. Take the umbrella." },
    ],
  },
  {
    id: "money",
    place: "lake",
    label: "Money",
    ask: "find my money",
    title: "He finds your money.",
    line: "And he asks before he touches it. Always.",
    clock: "11:10",
    opening: [
      { stamp: "Monday 9:15" },
      { you: "Why is there never anything left at the end of the month?" },
      { him: "Good question. Give me two days, and I will read the bills." },
      { stamp: "Today 11:10" },
    ],
    script: [
      {
        him: "You still pay for the gym, a film service and a second photo storage. You use none of them.",
        after: 1100,
      },
      {
        approval: {
          summary: "Cancel all three. You keep €59.98 a month.",
          status: "Approved",
        },
        after: 1500,
      },
      { press: "Approve" },
      { typing: 1000 },
      {
        completed: true,
        him: "All three are cancelled. That is €719.76 a year.",
      },
    ],
  },
  {
    id: "people",
    place: "meadow",
    label: "People",
    ask: "remember Anna’s birthday",
    title: "He remembers people.",
    line: "You said it once, in May. He brings it back when it matters.",
    clock: "14:25",
    opening: [
      { stamp: "12 May" },
      { you: "Anna would love a ceramics class, by the way" },
      { him: "Noted for her birthday." },
      { stamp: "Sunday 17:00" },
      { you: "Did I answer Tom?" },
      { him: "Yes, on Friday. He was happy about it." },
      { stamp: "Today 14:25" },
    ],
    script: [
      {
        him: {
          text: "Anna’s birthday is next week. Shall I book the ceramics class for you two?",
          item: {
            kind: "note",
            detail: "Anna · Gift ideas",
            actions: [{ label: "Book it", outcome: "Booked", primary: true }],
          },
        },
        after: 1500,
      },
      { press: "Book it" },
      { typing: 900 },
      {
        completed: true,
        him: {
          text: "Booked for Saturday at 11:00. She will think that you remembered. You did.",
          item: {
            kind: "schedule",
            detail: "Ceramics · Sat 11:00",
            canUndo: true,
          },
        },
      },
    ],
  },
  {
    id: "plans",
    place: "pines",
    label: "Plans",
    ask: "take us somewhere warm",
    title: "He makes it happen.",
    line: "From a wish to two tickets, before dinner.",
    clock: "18:05",
    opening: [
      { stamp: "Yesterday 22:10" },
      { you: "We need a break" },
      { him: "You both have 12 to 15 March free. Say the word." },
      { stamp: "Today 18:05" },
    ],
    script: [
      { you: "Somewhere warm in March, under €600?" },
      { typing: 1200 },
      {
        him: {
          text: "Lisbon, 12 to 15 March. €460 for two, with a hotel near the river. I can hold it until 20:00.",
          item: {
            kind: "schedule",
            detail: "Lisbon · 12 to 15 Mar",
            actions: [
              { label: "Show others" },
              { label: "Book it", outcome: "Booked", primary: true },
            ],
          },
        },
        after: 1700,
      },
      { press: "Book it" },
      { typing: 900 },
      {
        completed: true,
        him: "Done. The tickets are in your email, and your days off are asked for.",
      },
    ],
  },
];
