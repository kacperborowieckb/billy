// The conversations the page plays. Every name, time and price is an example
// of the kind of thing Billy does; the facts about Billy (Telegram, $5 a
// month, Forget) are on the page itself.
import type { Outfit } from "../art";
import { card, chips, task, tasks } from "./markup";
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
      { stamp: "Today 07:30" },
      {
        him: "Morning. Third short night this week, so I moved your run to the evening.",
        after: 600,
      },
      {
        him: `Here is today:${tasks(task("Invoice to Marta", "14:00"), task("Dentist", "17:30"), task("Easy run, 5 km", "19:00"))}`,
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
        him: `That flyer you photographed: the ceramics class Anna wanted opens sign-ups today.${card("note", "Anna · Gift ideas")}${chips("Book her a spot", "Not now")}`,
        after: 900,
      },
      { tap: ".chat-chip" },
      { typing: 900 },
      {
        him: `Booked in my browser, €45. I put it with her gift.${card("calendar", "Ceramics for Anna · Sat 10:00", true)}`,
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
        him: `Your goal: a design role by summer. Two new openings fit, and I drafted both applications from your portfolio Notes.${chips("Show me", "Tomorrow")}`,
        after: 900,
      },
      { tap: ".chat-chip" },
      { typing: 900 },
      {
        him: `Here they are. Sending waits for your yes.${card("email", "Studio North · Product designer")}${card("email", "Fieldwork · UI designer")}`,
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
      him: `Noted for her birthday in June.${card("note", "Anna · Gift ideas")}`,
      after: 2200,
    },
  ],
  [
    { stamp: "31 May" },
    {
      him: `Anna's birthday is next week. Book the ceramics class?${chips("Book it")}`,
      after: 700,
    },
    { tap: ".chat-chip", after: 2000 },
  ],
];
