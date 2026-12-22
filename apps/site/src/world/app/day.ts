import { receipt } from "../../scripts/markup";
import type { Step } from "../../scripts/markup";
import { euros } from "../money";

export type SceneId = "train" | "yes" | "trip" | "dad" | "faq";
export type ThingId = "seat" | "costs" | "ticket";
export type Answer = "Approve" | "Reject";

export interface Scene {
  id: SceneId;
  title: string;
  line: string;
  clock: string;
  told: string;
  thing?: ThingId;
}

export const day = "Monday, 18 May";

export const scenes: readonly Scene[] = [
  {
    id: "train",
    title: "Tell Billy. He’ll do it all.",
    line: "Billy writes first. He sees what is coming, does the errand, and asks only for your yes.",
    clock: "6:34",
    told: "Billy writes at 6:34. The 8:12 train is cancelled, and he already moved your seat to the 8:26.",
    thing: "seat",
  },
  {
    id: "yes",
    title: "He asks before he touches your money.",
    line: "Try it. The buttons in the chat work.",
    clock: "11:10",
    told: "Billy finds three subscriptions that you do not use. He cancels them after you press Approve.",
    thing: "costs",
  },
  {
    id: "trip",
    title: "He makes it happen.",
    line: "From a wish to two tickets, before dinner.",
    clock: "16:30",
    told: "You ask for somewhere warm in October, under €600. Billy finds Lisbon for €460, and books it when you say so.",
    thing: "ticket",
  },
  {
    id: "dad",
    title: "Some things are yours to do.",
    line: "He knows which ones, and he keeps the evening free for them.",
    clock: "20:45",
    told: "Billy tells you that your dad is home after his check-up. You call him.",
  },
  {
    id: "faq",
    title: "Ask him anything.",
    line: "Pick a question. He answers in the chat.",
    clock: "20:52",
    told: "The chat with Billy is open, and he waits for your question.",
  },
];

const subscriptions = [
  { name: "Gym", price: 34.99 },
  { name: "Film service", price: 12.99 },
  { name: "Photo storage", price: 12 },
];

const monthly = subscriptions.reduce((sum, { price }) => sum + price, 0);

export const costs = {
  rows: subscriptions.map(({ name, price }) => ({
    name,
    price: `€${price.toFixed(2)}`,
  })),
  before: euros(monthly),
  after: euros(0),
};

export const firstMessage =
  "Good morning. Your 8:12 is cancelled, so I moved you to the 8:26, as we agreed.";

export const morning: readonly Step[] = [
  { stamp: "Today 6:34" },
  {
    him: {
      text: firstMessage,
      rich: receipt([
        { title: "Saw the cancellation", note: "6:31" },
        { title: "Changed your seat", note: "6:33" },
        { title: "Told Ola you will be late", note: "6:34" },
      ]),
    },
    after: 500,
  },
];

export const morningThanks: readonly Step[] = [{ you: "You are the best" }];

export const question: readonly Step[] = [
  { stamp: "Today 11:10" },
  {
    him: "You pay for three things you never use.",
    after: 1100,
  },
  {
    approval: {
      summary: "Cancel the gym, the film service and the photo storage.",
      status: "Approved",
    },
    after: 300,
  },
];

export const replyTo: Record<Answer, readonly Step[]> = {
  Approve: [
    { typing: 1300 },
    {
      completed: true,
      him: `Done. You keep ${euros(monthly * 12)}\u00A0a\u00A0year.`,
    },
  ],
  Reject: [
    { typing: 700 },
    { him: "Then I leave them alone. I will not ask again." },
  ],
};

export const wish: readonly Step[] = [
  { stamp: "Today 16:30" },
  { you: "Somewhere warm in October, under\u00A0€600?" },
];

export const search: readonly Step[] = [
  { typing: 1900 },
  {
    him: "Found it. Two flights and a hotel near the river. I hold them for you.",
    after: 1500,
  },
];

export const go: readonly Step[] = [{ you: "Book it", after: 500 }];

export const booked: readonly Step[] = [
  { completed: true, him: "Done. The tickets are in your email." },
];

export const evening: readonly Step[] = [
  { stamp: "Today 20:45" },
  {
    him: "Your dad had his check-up on Friday. He is home, and you have nothing else tonight. Call him?",
    after: 1700,
  },
  { you: "Calling him now", after: 500 },
];

export const farewell: readonly Step[] = [
  { him: "Say hello from me. I will keep everything else quiet." },
];

export const invitation: readonly Step[] = [
  { stamp: "Today 20:52" },
  { him: "I am here. What do you want to know?" },
];

export const pastOf = (scene: SceneId, answer: Answer): readonly Step[] =>
  ({
    train: [...morning, { open: true }, ...morningThanks],
    yes: [...question, { press: answer }, ...replyTo[answer]],
    trip: [...wish, ...search, ...go, ...booked],
    dad: [...evening, ...farewell],
    faq: invitation,
  })[scene];
