// The app explorer's features (src/components/explorer.astro). Every name,
// time and price is an example of the kind of thing Billy does.
import type { IconName, Outfit } from "../art";
import { brief } from "./markup";
import type { Step } from "./markup";

export interface Feature {
  id: string;
  icon: IconName;
  title: string;
  line: string;
  outfit: Outfit;
  soon?: boolean;
  script: readonly Step[];
}

/** The app explorer: what Billy does today, then what is coming. */
export const today: readonly Feature[] = [
  {
    id: "recall",
    icon: "search",
    title: "Recall",
    line: "Ask, and he finds it, naming the Note.",
    outfit: "forest",
    script: [
      { you: "What did Anna want for her birthday?" },
      { typing: 900 },
      {
        him: {
          text: "The green notebook and a ceramics class. You told me in May.",
          item: {
            kind: "note",
            detail: "Anna · Gift ideas",
            actions: [{ label: "Remind me a week before", primary: true }],
          },
        },
      },
      { press: "Remind me a week before" },
      { typing: 700 },
      {
        completed: true,
        him: {
          text: "Done. I'll remind you on 7 June.",
          item: {
            kind: "reminder",
            detail: "Anna's gift · 7 Jun",
            canUndo: true,
          },
        },
      },
    ],
  },
  {
    id: "follow",
    icon: "email",
    title: "Follow-ups",
    line: "He notices what is still open and asks.",
    outfit: "office",
    script: [
      { stamp: "Today 10:15" },
      {
        him: {
          text: "Tom still hasn't sent the flat contract. Should I nudge him?",
          item: {
            kind: "sent",
            detail: "Message to Tom",
            actions: [
              { label: "Wait a day" },
              { label: "Nudge Tom", primary: true },
            ],
          },
        },
      },
      { press: "Nudge Tom" },
      { typing: 800 },
      {
        completed: true,
        him: {
          text: "Done. I'll message Tom at 9:00 tomorrow.",
          item: {
            kind: "reminder",
            detail: "Nudge Tom · Thu 9:00",
            canUndo: true,
          },
        },
      },
    ],
  },
  {
    id: "brief",
    icon: "brief",
    title: "Morning Brief",
    line: "Your day in one message, at 8:00.",
    outfit: "sports",
    script: [
      { stamp: "Today 8:00" },
      {
        him: {
          text: "Good morning. Here is your day.",
          rich: brief({
            day: "Thursday",
            weather: "9°, rain after 15:00",
            events: [
              { time: "10:30", title: "Dentist" },
              {
                time: "13:00",
                title: "Lunch with Anna",
                ask: { from: "Anna", time: "13:30" },
              },
              { time: "19:00", title: "Sam's birthday dinner" },
            ],
            loops: [
              { title: "Buy Sam's present", note: "Dinner tonight" },
              { title: "Book the follow-up", note: "Within 2 weeks" },
            ],
            quiet: "Quiet Hours until 8:00",
          }),
        },
      },
      { press: "Move" },
      { tick: 700 },
      { typing: 700 },
      {
        completed: true,
        him: "Both done, and lunch is at 13:30. Enjoy your evening.",
      },
    ],
  },
];
