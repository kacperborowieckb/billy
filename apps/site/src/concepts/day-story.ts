import { brief } from "../scripts/markup";
import type { Step } from "../scripts/markup";

export const cancellations = [
  { name: "Gym", why: "Last visit on 4 October", price: 39 },
  { name: "Film streaming", why: "Not opened since June", price: 12.99 },
  { name: "Photo storage", why: "You have a second one", price: 7.99 },
] as const;

export const savedPerMonth = cancellations.reduce(
  (sum, { price }) => sum + price,
  0
);
export const savedPerYear = savedPerMonth * 12;

export type Need = "cancel" | "buy";

export interface Entry {
  time: string;
  what: string;
  needs?: Need;
  open?: string;
}

export const dayLog: readonly Entry[] = [
  { time: "6:31", what: "Saw that your 8:10 train was cancelled" },
  { time: "6:33", what: "Moved you to the 8:25, window seat" },
  { time: "6:34", what: "Told Ola you would be ten minutes late" },
  { time: "7:50", what: "Read 26 emails and kept two for you" },
  { time: "7:52", what: "Moved lunch to 13:30, because Anna asked" },
  { time: "11:10", what: "Found three subscriptions you do not use" },
  {
    time: "11:12",
    what: "Cancelled them: €719.76 a year",
    needs: "cancel",
    open: "Cancel them: €719.76 a year",
  },
  { time: "14:25", what: "Waited 38 minutes for the clinic" },
  { time: "15:03", what: "Moved your check-up to Tuesday at 9:00" },
  { time: "18:05", what: "Found the red that Sam talked about in March" },
  {
    time: "18:06",
    what: "Paid €14 for it, ready to collect",
    needs: "buy",
    open: "Pay €14 for it",
  },
  { time: "21:00", what: "Kept your evening free, and thought of Dad" },
];

export const briefScript: readonly Step[] = [
  { stamp: "Today 8:00" },
  {
    him: {
      text: "Good morning, Maya. Anna asked for a later lunch, so I moved it. Two things need you.",
      rich: brief({
        day: "Thursday",
        weather: "9°, rain after 15:00",
        events: [
          { time: "10:30", title: "Budget review" },
          { time: "13:30", title: "Lunch with Anna" },
          { time: "19:00", title: "Sam’s birthday dinner" },
        ],
        loops: [
          { title: "Answer the landlord", note: "Draft is ready" },
          { title: "Sign the school form", note: "Due tomorrow" },
        ],
      }),
    },
    after: 1800,
  },
  { you: "Send the draft, and sign it" },
  { typing: 900 },
  { tick: 500 },
  {
    completed: true,
    him: "Both done. Take an umbrella for the way home.",
  },
];
