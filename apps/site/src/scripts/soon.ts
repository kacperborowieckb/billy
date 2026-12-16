// The app explorer's "Coming soon" features: where Billy is going. He writes
// first more often than you do, he reads what you already have (photos,
// screenshots, your calendar) so you type less, and he does the errand in
// his own browser. Every name, time and price is an example.
import type { Feature } from "./features";
import { loops, metric, receipt } from "./markup";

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
        him: {
          text: "From the screenshot you took: Tom's new address and his door code. I saved both.",
          item: { kind: "note", detail: "Tom · New flat", canUndo: true },
        },
      },
      {
        him: {
          text: "His housewarming is on Saturday. Want a Reminder to buy a plant?",
          item: {
            kind: "reminder",
            detail: "Plant for Tom · Fri 18:00",
            actions: [
              { label: "Skip" },
              {
                label: "Friday evening",
                outcome: "Reminder set for Fri 18:00",
                primary: true,
              },
            ],
          },
        },
      },
      { press: "Friday evening", after: 1200 },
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
      { stamp: "Today 9:10" },
      {
        him: "You went to the gym once in two months, at €39 a month. Cancel it?",
        after: 500,
      },
      {
        approval: {
          summary: "Cancel the gym membership on the gym site",
          status: "Approved",
        },
      },
      { press: "Approve" },
      { typing: 1100 },
      {
        completed: true,
        him: {
          text: "Cancelled. The last day is 31 December.",
          rich: receipt([
            { title: "Opened the gym site", note: "In my own browser" },
            { title: "Sent the cancellation form", note: "Ends 31 December" },
            {
              title: "Saved a Note",
              note: "Gym · Cancellation receipt",
              canUndo: true,
            },
          ]),
        },
        after: 500,
      },
      { open: true, after: 1200 },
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
      { stamp: "Today 19:00" },
      {
        him: {
          text: "Your week: 3 of 4 runs. The 10 km race is five weeks away.",
          rich: metric({
            name: "Runs",
            value: "3 runs",
            delta: "+1 on last week",
            values: [1, 2, 2, 1, 2, 3],
          }),
        },
      },
      {
        him: {
          text: "Add a long run on Saturday morning? Your calendar is free.",
          item: {
            kind: "schedule",
            detail: "Long run, 8 km · Sat 9:00",
            actions: [
              { label: "Not this week" },
              {
                label: "Add it",
                outcome: "Added to your calendar",
                primary: true,
              },
            ],
          },
        },
      },
      { press: "Add it", after: 1200 },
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
      { stamp: "Today 17:40" },
      {
        him: {
          text: "You want to lead a team next year, and your 1:1 is tomorrow. Three points from your Notes:",
          rich: loops(
            [
              { title: "Ask about the lead role", note: "Your goal" },
              { title: "The launch you ran in May", note: "A win to name" },
              { title: "Budget for a course", note: "An ask" },
            ],
            "points"
          ),
        },
      },
      {
        him: {
          text: "Put them in the meeting notes?",
          item: {
            kind: "note",
            detail: "1:1 with Ola · Thu 10:00",
            actions: [
              { label: "Not now" },
              {
                label: "Add them",
                outcome: "Added to the notes",
                primary: true,
              },
            ],
          },
        },
      },
      { press: "Add them", after: 1200 },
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
      { stamp: "Today 12:30" },
      {
        him: {
          text: "You and Jakub have not talked since August. He started his new job today. Send him a few words?",
          item: {
            kind: "sent",
            detail: "Message to Jakub",
            actions: [{ label: "Later" }, { label: "Draft it", primary: true }],
          },
        },
      },
      { press: "Draft it" },
      { typing: 900 },
      {
        him: '"Big day! Hope the first week is good. Beer on Friday?"',
        after: 400,
      },
      {
        approval: {
          summary: "Send this message to Jakub",
          status: "Approved. Sent.",
        },
      },
    ],
  },
];
