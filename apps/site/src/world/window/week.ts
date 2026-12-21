import type { paintings } from "../../landscape/paintings";
import { receipt } from "../../scripts/markup";
import type { Step } from "../../scripts/markup";

type PaintingName = keyof typeof paintings;

export interface Scene {
  id?: string;
  painting: PaintingName;
  when: string;
  title: string;
  line: string;
  talk: readonly Step[];
  answers?: { Approved: string; Rejected: string };
}

const openReceipt = (steps: Parameters<typeof receipt>[0]) =>
  receipt(steps).replace("card receipt", "card receipt is-open");

export const firstPainting: PaintingName = "river";

export const week: readonly Scene[] = [
  {
    painting: "lake",
    when: "Monday, 6:34",
    title: "He writes first.",
    line: "Your train was cancelled three minutes ago.",
    talk: [
      {
        him: {
          text: "Good morning. Your 8:12 is cancelled, so I moved you to the 8:26, as we agreed. Window seat, same price.",
          rich: openReceipt([
            { title: "Saw the cancellation", note: "6:31" },
            { title: "Changed your seat", note: "6:33" },
            { title: "Told Ola you will be late", note: "6:34" },
          ]),
        },
      },
      { you: "You are the best" },
    ],
  },
  {
    id: "yes",
    painting: "meadow",
    when: "Tuesday, 11:10",
    title: "He asks before he touches your money.",
    line: "Try it. The buttons work.",
    talk: [
      {
        him: "You still pay for the gym, a film service and extra photo storage. You use none of them.",
      },
      {
        approval: {
          summary: "Cancel all three. You keep €59.98 a month.",
          status: "Approved",
        },
      },
    ],
    answers: {
      Approved: "All three are cancelled. That is €719.76 a year.",
      Rejected: "Then I leave them alone. I will not ask again.",
    },
  },
  {
    painting: "cabin",
    when: "Thursday, 16:30",
    title: "He makes it happen.",
    line: "From a wish to two tickets, before dinner.",
    talk: [
      { you: "Somewhere warm in October, under €600?" },
      {
        him: {
          text: "Lisbon, 14 to 17 October. €460 for two, with a hotel near the river.",
          item: { kind: "schedule", detail: "Lisbon · 14 to 17 Oct" },
        },
      },
      { you: "Book it" },
      { him: "Done. The tickets are in your email." },
    ],
  },
  {
    painting: "pines",
    when: "Sunday, 20:45",
    title: "Some things are yours to do.",
    line: "He knows which ones, and he keeps the evening free for them.",
    talk: [
      {
        him: "Your dad had his check-up on Friday. He is home, and you have nothing else tonight. Call him?",
      },
      { you: "Calling him now" },
      { him: "Say hello from me. I will keep everything else quiet." },
    ],
  },
];

export const replies: Record<string, string> = {
  trip: "Lisbon, in October. They hold it for you until 18:00.",
  insurance: "I called them. Same cover, €174 less a year.",
  school: "I read all 900 words, so you do not have to.",
};
