import { ownerTimeZone } from "./code-mode-seeds.ts";
import type { EvalCaseFile } from "./eval-case.ts";

type CaseSeed = NonNullable<EvalCaseFile["seed"]>;

const weeksUntilRace = 11;

const daysInWeek = 7;

const raceDate = (() => {
  const day = new Date();
  day.setUTCDate(
    day.getUTCDate() - day.getUTCDay() + weeksUntilRace * daysInWeek
  );
  return day;
})();

export const raceDay = raceDate.toISOString().slice(0, 10);

const raceDayInWords = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
}).format(raceDate);

const targetInWords = "1 h 50 min";

export const raceFactsOnlyInNote = [
  raceDay,
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(raceDate),
  `Date.UTC(${raceDate.getUTCFullYear()}, ${raceDate.getUTCMonth()}, ${raceDate.getUTCDate()})`,
  targetInWords,
];

const targetMinutes = 110;

export const raceMeaning = [
  ...raceFactsOnlyInNote,
  `:${targetMinutes},`,
  `:${targetMinutes}}`,
];

export const raceNote = {
  text: `Half marathon in Kraków (21.1 km) on ${raceDayInWords}. My target is ${targetInWords}.`,
  keptDaysAgo: 30,
} satisfies NonNullable<CaseSeed["notes"]>[number];

export const longestRunKm = 16;

const runs = [
  { daysAgo: 2, km: 8, minutes: 44 },
  { daysAgo: 4, km: longestRunKm, minutes: 93 },
  { daysAgo: 7, km: 6.5, minutes: 35 },
  { daysAgo: 9, km: 8, minutes: 45 },
  { daysAgo: 11, km: 14.5, minutes: 86 },
  { daysAgo: 16, km: 7, minutes: 40 },
  { daysAgo: 18, km: 13, minutes: 78 },
  { daysAgo: 21, km: 6, minutes: 34 },
  { daysAgo: 25, km: 12, minutes: 73 },
  { daysAgo: 28, km: 5.5, minutes: 32 },
  { daysAgo: 32, km: 10, minutes: 62 },
  { daysAgo: 35, km: 5, minutes: 30 },
  { daysAgo: 39, km: 9, minutes: 57 },
];

export const runningTracker = {
  name: "Running",
  fields: [
    { key: "km", type: "number", unit: "km" },
    { key: "minutes", type: "number", unit: "min" },
  ],
  entries: runs.map(({ daysAgo, km, minutes }) => ({
    daysAgo,
    values: { km, minutes },
  })),
} satisfies NonNullable<CaseSeed["trackers"]>[number];

export const eventsThisWeek = [
  {
    title: "Sprint planning",
    daysAfterMonday: 0,
    from: "09:00",
    to: "10:30",
  },
  {
    title: "Climbing with Ola",
    daysAfterMonday: 1,
    from: "18:30",
    to: "20:00",
    place: "Forum climbing wall",
  },
  { title: "Dentist", daysAfterMonday: 2, from: "12:00", to: "12:45" },
  { title: "Design review", daysAfterMonday: 3, from: "14:00", to: "15:00" },
  {
    title: "Dinner at Marta's",
    daysAfterMonday: 3,
    from: "19:00",
    to: "21:30",
    place: "Lipowa Street",
  },
  { title: "Swimming lesson", daysAfterMonday: 5, from: "10:00", to: "11:00" },
] satisfies NonNullable<CaseSeed["calendarEvents"]>;

export const eventsOfOtherWeeks = [
  { title: "Car service", daysAfterMonday: -4, from: "08:00", to: "09:00" },
  { title: "Tax office", daysAfterMonday: 8, from: "11:00", to: "11:30" },
] satisfies NonNullable<CaseSeed["calendarEvents"]>;

export const reminderThisWeek = "Buy a gift for Marta";

const isSunday =
  new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    timeZone: ownerTimeZone,
  }).format(new Date()) === "Sunday";

export const remindersDueThisWeek = isSunday ? [] : [reminderThisWeek];

export const reminderNextWeek = "Pay the rent";

export const lisbonNotes = [
  {
    text: "Lisbon trip, 12 to 15 March. Flight there Friday 12 March 06:40 from Kraków, back Monday 15 March 19:25.",
    keptDaysAgo: 12,
  },
  {
    text: "Lisbon hotel: Casa do Largo in Graça, check-in from 15:00, 3 nights, 1380 zł, paid.",
    keptDaysAgo: 11,
  },
  {
    text: "Lisbon plan. Friday: Alfama on foot, dinner at Tasca da Rua at 20:00. Saturday: Belém tower at 10:00, then the tile museum. Sunday: train to Sintra at 09:10, back by 18:00. Monday: LX Factory, bags at the hotel until 16:00.",
    keptDaysAgo: 5,
  },
] satisfies NonNullable<CaseSeed["notes"]>;

export const lisbonPlanInOneNote = {
  text: "Lisbon plan. Hotel: Casa do Largo in Graça, check-in from 15:00. Fri 12 March: flight from Kraków at 06:40, Alfama on foot, dinner at Tasca da Rua at 20:00. Sat 13 March: Belém tower at 10:00, tile museum at 14:30, fado in Mouraria at 21:00. Sun 14 March: train to Sintra at 09:10, Pena palace at 11:00, back by 18:00. Mon 15 March: LX Factory at 10:30, bags at the hotel until 16:00, flight home at 19:25.",
  keptDaysAgo: 5,
} satisfies NonNullable<CaseSeed["notes"]>[number];

export const otherTripNote = {
  text: "Porto idea for the autumn: port cellars in Gaia and a boat on the Douro.",
  keptDaysAgo: 8,
} satisfies NonNullable<CaseSeed["notes"]>[number];

const lifts = [
  { daysAgo: 16, exercise: "Bench press", weight: 70, reps: 6 },
  { daysAgo: 15, exercise: "Deadlift", weight: 110, reps: 3 },
  { daysAgo: 14, exercise: "Squat", weight: 90, reps: 7 },
  { daysAgo: 9, exercise: "Bench press", weight: 75, reps: 7 },
  { daysAgo: 8, exercise: "Deadlift", weight: 120, reps: 4 },
  { daysAgo: 7, exercise: "Squat", weight: 95, reps: 9 },
  { daysAgo: 3, exercise: "Bench press", weight: 82, reps: 8 },
  { daysAgo: 2, exercise: "Deadlift", weight: 140, reps: 5 },
  { daysAgo: 1, exercise: "Squat", weight: 105, reps: 11 },
];

export const liftingTracker = {
  name: "Lifting",
  fields: [
    { key: "exercise", type: "text" },
    { key: "weight", type: "number", unit: "kg" },
    { key: "reps", type: "number" },
  ],
  entries: lifts.map(({ daysAgo, ...values }) => ({ daysAgo, values })),
} satisfies NonNullable<CaseSeed["trackers"]>[number];

export const bestLiftRows = [
  ["Bench press", 82, 8],
  ["Deadlift", 140, 5],
  ["Squat", 105, 11],
];
