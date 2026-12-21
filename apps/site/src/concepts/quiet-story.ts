import type { Place } from "./talks";

export const neverAgain = [
  "Waiting on hold",
  "Reading the long school email",
  "Comparing 41 flights",
  "Paying for a gym you do not visit",
  "Filling in the same form",
  "Forgetting what they told you in March",
] as const;

export interface Proof {
  place: Place;
  said: string;
  got: string;
  figure: string;
  tag: string;
  reply: string;
}

export const proofs: readonly Proof[] = [
  {
    place: "lake",
    said: "Why is there never anything left at the end of the month?",
    got: "Three forgotten subscriptions, cancelled.",
    figure: "€719.76",
    tag: "back with you, every year",
    reply: "All three are cancelled. The gym was polite about it.",
  },
  {
    place: "meadow",
    said: "Can you move my check-up? They only take calls",
    got: "Tuesday at nine, in your calendar.",
    figure: "38 min",
    tag: "on hold, but not yours",
    reply: "Moved to Tuesday at 9:00. They have nice music.",
  },
  {
    place: "pines",
    said: "Somewhere warm in March, under €600?",
    got: "Lisbon for two, with a hotel near the river.",
    figure: "€460",
    tag: "booked before dinner",
    reply: "Done. The tickets are in your email.",
  },
];

export interface Notice {
  time: string;
  text: string;
}

export const notices: readonly Notice[] = [
  {
    time: "6:40",
    text: "Your 8:12 is cancelled. You are on the 8:26 now, window seat, and Ola knows. Sleep ten more minutes.",
  },
  {
    time: "11:10",
    text: "The landlord wrote again. A friendly answer is ready, and it waits for your yes.",
  },
  {
    time: "14:25",
    text: "Rain from 15:00, so I moved your run to 18:30. It will be dry, and the light will be good.",
  },
  {
    time: "18:05",
    text: "Sam’s dinner is at seven. You said in March that Sam loves a Portuguese red. The corner shop kept one for you.",
  },
  {
    time: "21:00",
    text: "Your dad is home from his check-up, and you have nothing until bed. Call him?",
  },
];

export const receiptOfTheDay = [
  ["6:31", "Saw that your 8:12 train was cancelled"],
  ["6:33", "Moved you to the 8:26, window seat"],
  ["6:34", "Told Ola that you would be ten minutes late"],
  ["11:10", "Found three subscriptions that you do not use"],
  ["11:12", "Cancelled them: €719.76 a year", "You said yes"],
  ["13:47", "Waited 38 minutes for the clinic"],
  ["14:25", "Moved your check-up to Tuesday at 9:00"],
  ["16:31", "Compared 41 flights to somewhere warm"],
  ["16:33", "Booked Lisbon, 12 to 15 March: €460", "You said yes"],
  ["18:05", "Remembered the red that Sam talked about"],
  ["18:06", "Paid €14 for it, ready to collect", "You said yes"],
  ["21:00", "Kept your evening free, and thought of Dad"],
] as const;
