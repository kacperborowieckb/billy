import { receipt } from "../scripts/markup";
import type { Step } from "../scripts/markup";

export const skies = ["river", "lake", "meadow", "pines"] as const;

export type Sky = (typeof skies)[number];

export type StopId = "train" | "money" | "clinic" | "trip" | "wine" | "dad";

export interface Stop {
  id: StopId;
  title: string;
  line: string;
  clock: string;
  sky: Sky;
  turn: number;
  opening: readonly Step[];
  script: readonly Step[];
}

const besideTalk = 0.063;
const besideBilly = 0.047;
const placeOnStrip = (slot: number, nudge = 0) =>
  (slot + 0.5 + nudge) / 8 - besideTalk;

export const stops: readonly Stop[] = [
  {
    id: "train",
    title: "Billy writes first.",
    line: "Your train was cancelled at 6:31. At 6:34 it was no longer your problem.",
    clock: "6:40",
    sky: "river",
    turn: placeOnStrip(1, 0.12),
    opening: [],
    script: [
      { typing: 700 },
      {
        him: {
          text: "Good morning. Your 8:12 is cancelled, so I moved you to the 8:26, as we agreed. Window seat, same price.",
          rich: receipt([
            { title: "Saw the cancellation", note: "6:31" },
            { title: "Changed your seat", note: "6:33" },
            { title: "Told Ola you will be late", note: "6:34" },
          ]),
        },
        after: 900,
      },
      { open: true },
    ],
  },
  {
    id: "money",
    title: "He finds your money.",
    line: "And he asks before he touches it. Always.",
    clock: "11:10",
    sky: "lake",
    turn: placeOnStrip(2),
    opening: [],
    script: [
      {
        him: "You still pay for the gym, a film service and extra photo storage. You use none of\u00A0them.",
        after: 900,
      },
      {
        approval: {
          summary: "Cancel all three. You keep €59.98\u00A0a\u00A0month.",
          status: "Approved",
        },
        after: 1500,
      },
      { press: "Approve" },
      { typing: 900 },
      {
        completed: true,
        him: "All three are cancelled. That is €719.76\u00A0a\u00A0year.",
      },
    ],
  },
  {
    id: "clinic",
    title: "He waits on hold.",
    line: "The clinic only takes calls. Billy calls, waits, and gets the time that fits you.",
    clock: "14:25",
    sky: "lake",
    turn: placeOnStrip(3),
    opening: [],
    script: [
      { you: "Can you move my check-up? They only take calls" },
      { typing: 1500 },
      {
        completed: true,
        him: {
          text: "Moved to Tuesday at 9:00. I waited 38\u00A0minutes, so you did not have to.",
          rich: receipt([
            { title: "Called the clinic", note: "13:47" },
            { title: "Waited on hold", note: "38 min" },
            { title: "Put it in your calendar", note: "Tue 9:00" },
          ]),
        },
        after: 800,
      },
      { open: true },
    ],
  },
  {
    id: "trip",
    title: "He makes it happen.",
    line: "From a wish to two tickets, before dinner.",
    clock: "16:30",
    sky: "meadow",
    turn: placeOnStrip(4, 0.08),
    opening: [],
    script: [
      { you: "Somewhere warm in October, under\u00A0€600?" },
      { typing: 1200 },
      {
        him: {
          text: "Lisbon, 14 to 17 October. €460 for two, with a hotel near the river.",
          item: {
            kind: "schedule",
            detail: "Lisbon · 14 to 17 Oct",
            actions: [
              { label: "Show others" },
              { label: "Book it", outcome: "Booked", primary: true },
            ],
          },
        },
        after: 1700,
      },
      { press: "Book it" },
      { typing: 800 },
      { completed: true, him: "Done. The tickets are in your email." },
    ],
  },
  {
    id: "wine",
    title: "You said it once, in March.",
    line: "He kept it until the evening when it mattered.",
    clock: "18:05",
    sky: "pines",
    turn: placeOnStrip(5),
    opening: [
      { stamp: "14 March" },
      { you: "Sam would not stop talking about that Portuguese red" },
      { stamp: "Today 18:05" },
    ],
    script: [
      {
        him: {
          text: "Sam’s birthday dinner is at seven. The shop on your corner has that Portuguese red. €14. Shall I pay?",
          item: {
            kind: "note",
            detail: "Sam · Likes",
            actions: [{ label: "Pay €14", outcome: "Paid", primary: true }],
          },
        },
        after: 1700,
      },
      { press: "Pay €14" },
      { typing: 800 },
      { completed: true, him: "Collect it on your way, before 18:45." },
    ],
  },
  {
    id: "dad",
    title: "Some things are yours to do.",
    line: "He knows which ones, and he keeps the evening free for them.",
    clock: "20:45",
    sky: "pines",
    turn: placeOnStrip(6),
    opening: [],
    script: [
      {
        him: "Your dad had his check-up today. He is home now, and you have nothing else tonight. Call\u00A0him?",
        after: 1400,
      },
      { you: "Calling him now" },
      { typing: 700 },
      { him: "Say hello from me. I will keep everything else quiet." },
    ],
  },
];

export const homeTurn = 0.5 / 8 - besideBilly;
export const homeAgain = placeOnStrip(8);
