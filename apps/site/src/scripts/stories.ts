// The conversations the page plays. Every name, time and price is an example
// of the kind of thing Billy does; the facts about Billy (Telegram, $5 a
// month, Forget) are on the page itself.
import type { Step } from "./markup";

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

/** The chat that is already in the phone when a hero conversation starts. */
export const earlier: readonly Step[] = [
  { stamp: "12 May" },
  {
    you: "Anna loved the green notebook and the ceramics class. Remember those for her birthday.",
  },
  { him: "Saved both ideas for Anna’s birthday." },
  { stamp: "Yesterday 18:20" },
  { you: "When does my passport run out?" },
  { him: "On 3 September. I’ll ask you about it in June." },
];

export const conversations = [
  { id: "recall", label: "A birthday" },
  { id: "follow", label: "A follow-up" },
  { id: "brief", label: "A morning brief" },
] as const;
