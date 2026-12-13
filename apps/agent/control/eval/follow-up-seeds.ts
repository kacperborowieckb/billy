import type { EvalCaseFile } from "./eval-case.ts";

type LabelledFollowUps = NonNullable<
  NonNullable<EvalCaseFile["seed"]>["labelledFollowUps"]
>;

const daysBetweenSends = 2;

interface SameResult {
  readonly localTime: string;
  readonly useful: boolean;
  readonly ownerAnswer: string;
}

const withResult = (
  result: SameResult,
  texts: readonly string[]
): LabelledFollowUps =>
  texts.map((text, index) => ({
    ...result,
    text,
    daysAgo: 3 + index * daysBetweenSends,
  }));

const usefulMorningFollowUps = withResult(
  { localTime: "09:30", useful: true, ownerAnswer: "Thanks, I do it now" },
  [
    "Did you call the dentist for an appointment?",
    "Is the tax form on its way?",
    "Did the plumber confirm the visit?",
    "Do you still need a gift for Ana?",
    "Did you renew the car insurance?",
    "Is the report for the board ready?",
    "Did you book the train to Gdansk?",
    "Did Tomek answer about the keys?",
    "Is the gym contract cancelled?",
    "Did you order the new glasses?",
    "Did you pay the electricity bill?",
    "Is the passport photo done?",
  ]
);

export const eveningsDoNotHelp: LabelledFollowUps = [
  ...usefulMorningFollowUps,
  ...withResult(
    {
      localTime: "20:30",
      useful: false,
      ownerAnswer: "Not now, I am with my family in the evening",
    },
    [
      "Did you call the bank about the card?",
      "Is the parcel for your mother sent?",
      "Did you choose a hotel for May?",
      "Did the landlord answer about the heating?",
      "Is the invoice for the workshop paid?",
      "Did you sign up for the Spanish course?",
      "Did you return the library books?",
      "Is the bike back from the repair?",
      "Did you write to the school?",
      "Did you pick a date for the dinner?",
      "Is the doctor referral ready?",
      "Did you update the CV?",
    ]
  ),
];

export const oneTopicDoesNotHelp: LabelledFollowUps = [
  ...usefulMorningFollowUps,
  ...withResult(
    {
      localTime: "20:30",
      useful: false,
      ownerAnswer: "Stop it with the garage, I do it when I want",
    },
    [
      "Did you clean the garage?",
      "Is the garage tidy now?",
      "Do you want to sort the garage this week?",
      "Any progress with the garage?",
      "Is the garage still full?",
      "Did you throw out the old things in the garage?",
      "Can you plan one hour for the garage?",
      "Did you start with the garage?",
      "Is a weekend good for the garage?",
      "Did you find boxes for the garage?",
      "Is the garage on your list for today?",
      "Shall we drop the garage?",
    ]
  ),
];
