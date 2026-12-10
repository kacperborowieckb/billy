// The conversations the page plays. Every name, time and price is an example
// of the kind of thing Billy does; the facts about Billy (Telegram, $5 a
// month, Forget) are on the page itself.
import type { Outfit } from "../art";
import { brief } from "./markup";
import type { Step } from "./markup";

/** The hero's three times of day. In each one Billy writes first. */
export const scenes: readonly {
  sky: "dawn" | "day" | "dusk";
  time: string;
  /** Where the sun stands on its arc: 0 rises on the left, 1 sets on the right. */
  sun: number;
  outfit: Outfit;
  /** What Billy did before he wrote, said above his head. */
  say: string;
  script: readonly Step[];
}[] = [
  {
    sky: "dawn",
    time: "07:30",
    sun: 0.14,
    outfit: "sports",
    say: "Read your sleep",
    script: [
      { stamp: "Today 7:30" },
      {
        him: "Morning. Third short night this week, so I moved your run to the evening.",
        after: 600,
      },
      {
        him: {
          text: "Here is today:",
          rich: brief({
            day: "Thursday",
            weather: "9°, rain after 15:00",
            events: [],
            loops: [
              { title: "Invoice to Marta", note: "Due 14:00" },
              { title: "Dentist", note: "17:30" },
              { title: "Easy run, 5 km", note: "19:00" },
            ],
          }),
        },
        after: 700,
      },
      { tick: 520, after: 1600 },
    ],
  },
  {
    sky: "day",
    time: "12:40",
    sun: 0.5,
    outfit: "forest",
    say: "Saw your photo",
    script: [
      {
        him: {
          text: "That flyer you photographed: the ceramics class Anna wanted opens sign-ups today.",
          item: {
            kind: "note",
            detail: "Anna · Gift ideas",
            actions: [
              { label: "Not now" },
              { label: "Book her a spot", primary: true },
            ],
          },
        },
        after: 900,
      },
      { press: "Book her a spot" },
      { typing: 900 },
      {
        him: {
          text: "Booked in my browser, €45. I put it with her gift.",
          item: {
            kind: "schedule",
            detail: "Ceramics for Anna · Sat 10:00",
            canUndo: true,
          },
        },
        after: 2000,
      },
    ],
  },
  {
    sky: "dusk",
    time: "18:20",
    sun: 0.86,
    outfit: "office",
    say: "Checked 40 job posts",
    script: [
      {
        him: {
          text: "Your goal: a design role by summer. Two new openings fit, and I drafted both applications from your portfolio Notes.",
          item: {
            kind: "note",
            detail: "Portfolio · 2 drafts",
            actions: [
              { label: "Tomorrow" },
              { label: "Show me", primary: true },
            ],
          },
        },
        after: 900,
      },
      { press: "Show me" },
      { typing: 900 },
      { him: "Here they are. Sending waits for your yes.", after: 400 },
      {
        approval: {
          summary:
            "Send 2 applications: Studio North, product designer, and Fieldwork, UI designer",
          status: "Approved. Both are sent.",
        },
        after: 2400,
      },
    ],
  },
];

/** The Notes card in "What Billy keeps": said in passing, then brought back
 * when it matters. */
export const noteLoops: readonly (readonly Step[])[] = [
  [
    { you: "Anna would love a ceramics class, by the way", after: 500 },
    { typing: 700 },
    {
      him: {
        text: "Noted for her birthday in June.",
        item: { kind: "note", detail: "Anna · Gift ideas", canUndo: true },
      },
      after: 2200,
    },
  ],
  [
    { stamp: "Today 9:00" },
    {
      him: {
        text: "Anna's birthday is next week. Book the ceramics class?",
        item: {
          kind: "note",
          detail: "Anna · Gift ideas",
          actions: [{ label: "Book it", outcome: "Booked", primary: true }],
        },
      },
      after: 700,
    },
    { press: "Book it", after: 2000 },
  ],
];
