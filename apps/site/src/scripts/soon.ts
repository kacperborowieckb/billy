// The app explorer's "Coming soon" features: where Billy is going. He writes
// first more often than you do, he reads what you already have (photos,
// screenshots, your calendar) so you type less, and he does the errand in
// his own browser. Every name, time and price is an example.
import type { Feature } from "./features";
import { card, chips, task, tasks } from "./markup";

export const soon: readonly Feature[] = [
  {
    id: "capture",
    icon: "note",
    title: "Capture without typing",
    line: "A photo, a screenshot or a voice memo is enough.",
    outfit: "forest",
    soon: true,
    script: [
      { stamp: "Today 16:05" },
      {
        him: `From the screenshot you took: Tom's new address and his door code. I saved both.${card("note", "Tom · New flat")}`,
      },
      {
        him: `His housewarming is on Saturday. Want a Reminder to buy a plant?${chips("Friday evening", "Skip")}`,
      },
      { tap: ".chat-chip" },
      { typing: 700 },
      { him: `Set.${card("reminder", "Plant for Tom · Fri 18:00")}` },
    ],
  },
  {
    id: "browser",
    icon: "web",
    title: "His own browser",
    line: "Forms, bookings and cancellations, done on the site.",
    outfit: "office",
    soon: true,
    script: [
      { stamp: "Tuesday 09:10" },
      {
        him: `You went to the gym once in two months, at €39 a month. Cancel it?${chips("Cancel it", "Keep it")}`,
      },
      { tap: ".chat-chip" },
      { typing: 1100 },
      { him: card("web", "gym site · cancellation form"), after: 500 },
      {
        him: `Cancelled. The last day is 31 December, and I filed the confirmation.${card("email", "Membership cancelled · Receipt")}`,
      },
    ],
  },
  {
    id: "goals",
    icon: "brief",
    title: "Goals and habits",
    line: "A weekly look at your progress, before you ask.",
    outfit: "sports",
    soon: true,
    script: [
      { stamp: "Sunday 19:00" },
      {
        him: `Your week: 3 of 4 runs and 2 evenings of reading. The 10 km race is five weeks away.${tasks(task("Runs", "3 of 4"), task("Reading", "2 of 3"), task("Sleep before 23:30", "4 of 7"))}`,
      },
      { tick: 500 },
      {
        him: `Add a long run on Saturday morning? Your calendar is free.${chips("Add it", "Not this week")}`,
      },
      { tap: ".chat-chip" },
      { typing: 700 },
      { him: `Added.${card("calendar", "Long run, 8 km · Sat 9:00", true)}` },
    ],
  },
  {
    id: "career",
    icon: "email",
    title: "Career",
    line: "He keeps your long goals in mind at work too.",
    outfit: "office",
    soon: true,
    script: [
      { stamp: "Wednesday 17:40" },
      {
        him: `You want to lead a team next year, and your 1:1 is tomorrow. Three points from your Notes:${tasks(task("Ask about the lead role", "goal"), task("The launch you ran in May", "win"), task("Budget for a course", "ask"))}`,
      },
      { tick: 450 },
      { him: `Put them in the meeting notes?${chips("Add them", "Not now")}` },
      { tap: ".chat-chip" },
      { typing: 700 },
      { him: `Added.${card("calendar", "1:1 with Ola · Thu 10:00")}` },
    ],
  },
  {
    id: "people",
    icon: "reminder",
    title: "People",
    line: "He notices who you have not talked to in a while.",
    outfit: "forest",
    soon: true,
    script: [
      { stamp: "Monday 12:30" },
      {
        him: `You and Jakub have not talked since August. He started his new job today. Send him a few words?${chips("Draft it", "Later")}`,
      },
      { tap: ".chat-chip" },
      { typing: 900 },
      {
        him: `"Big day! Hope the first week is good. Beer on Friday?" Sending waits for your yes.${card("email", "Message to Jakub · Draft")}`,
      },
    ],
  },
];
