// The app explorer's features (src/components/explorer.astro). Every name,
// time and price is an example of the kind of thing Billy does.
import type { IconName, Outfit } from "../art";
import { card, chips, task, tasks } from "./markup";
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
        him: `The green notebook and a ceramics class. You told me in May.${card("note", "Anna · Gift ideas")}${chips("Remind me a week before")}`,
      },
      { tap: ".chat-chip" },
      { typing: 700 },
      {
        him: `Done. I'll remind you on 7 June.${card("reminder", "Anna's gift · 7 Jun")}`,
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
      { stamp: "Wednesday 10:15" },
      {
        him: `Tom still hasn't sent the flat contract. Should I nudge him?${chips("Nudge Tom", "Wait a day")}`,
      },
      { tap: ".chat-chip" },
      { typing: 800 },
      {
        him: `Done. I'll message Tom at 9:00 tomorrow.${card("reminder", "Nudge Tom · Thu 9:00")}`,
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
      { stamp: "Today 08:00" },
      {
        him: `Good morning. Three things today:${tasks(task("Invoice to Marta", "14:00"), task("Dentist", "17:30"), task("Call mum", "18:00"))}`,
      },
      { tick: 700 },
      { typing: 700 },
      { him: "That's all three. Enjoy your evening." },
    ],
  },
];
