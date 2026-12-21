import { euros } from "./money";

export interface Work {
  doing: string;
  done: string;
}

export interface Errand {
  id: string;
  ask: string;
  work: readonly Work[];
  thing: string;
}

const insuranceWas = 612;
const insuranceIs = 438;
const flights = 148;
const hotel = 312;

const weeks = [12, 15, 14, 19, 22, 18, 26, 30];

export const errands: readonly Errand[] = [
  {
    id: "refund",
    ask: "The blender broke after a month",
    work: [
      {
        doing: "Looking for the receipt",
        done: "Found the receipt",
      },
      { doing: "Writing to the shop", done: "Wrote to the shop" },
      {
        doing: "Writing again, politely",
        done: "Wrote again, politely",
      },
    ],
    thing: `<div class="thing slip"><p class="thing-label">Refund</p><p class="figure huge">${euros(89)}</p><p>Back on your card on Friday.</p><ul><li>2 emails to the shop</li><li>1 photo of the blender</li><li>0 forms for you</li></ul></div>`,
  },
  {
    id: "trip",
    ask: "Somewhere warm, under €600",
    work: [
      {
        doing: "Checking your calendar",
        done: "Checked your calendar",
      },
      {
        doing: "Comparing 41 flights",
        done: "Compared 41 flights",
      },
      { doing: "Calling the hotel", done: "Held a room" },
    ],
    thing: `<div class="thing ticket"><div><p class="thing-label">Lisbon, 14 to 17 October</p><p class="figure route"><span>WAW</span><i></i><span>LIS</span></p><p class="fine">Direct, hand luggage included. The room has a balcony and a late check-out.</p></div><div class="stub"><p class="figure">${euros(flights + hotel)}</p><p class="fine">Flights ${euros(flights)}<br>Hotel ${euros(hotel)}</p><b>Held until 18:00</b></div></div>`,
  },
  {
    id: "dinner",
    ask: "Dinner for four on Friday. Ola is vegan",
    work: [
      { doing: "Reading six menus", done: "Read six menus" },
      {
        doing: "Calling the one you like",
        done: "Called the one you like",
      },
      { doing: "Telling everyone", done: "Told everyone" },
    ],
    thing: `<div class="thing sign"><p class="figure">Reserved</p><p class="figure when">Friday, 19:30</p><p>Table for four, by the window.<br>They have a vegan menu for Ola.</p></div>`,
  },
  {
    id: "insurance",
    ask: "My car insurance went up again",
    work: [
      { doing: "Reading your policy", done: "Read your policy" },
      {
        doing: "Asking five insurers",
        done: "Asked five insurers",
      },
      { doing: "Calling yours back", done: "Called yours back" },
    ],
    thing: `<div class="thing compare"><p class="thing-label">Car insurance, same cover</p><div class="bar-row"><span>They asked</span><i style="--share: 100%"></i><b class="figure">€${insuranceWas}</b></div><div class="bar-row is-new"><span>You pay</span><i style="--share: ${(insuranceIs / insuranceWas) * 100}%"></i><b class="figure">€${insuranceIs}</b></div><p>That is €${insuranceWas - insuranceIs} less a year, after one call of 41 minutes. His minutes.</p></div>`,
  },
  {
    id: "school",
    ask: "The school sent another long email",
    work: [
      {
        doing: "Reading all 900 words",
        done: "Read all 900 words",
      },
      { doing: "Looking for dates", done: "Found two dates" },
      {
        doing: "Filling in the form",
        done: "Filled in the form",
      },
    ],
    thing: `<div class="thing list"><p class="figure">The long email, short</p><ul><li class="is-ticked"><b>Trip on 21 May</b><span>In your calendar</span></li><li class="is-ticked"><b>Consent form</b><span>Filled in, sign with one tap</span></li><li class="is-ticked"><b>Swimming kit on Monday</b><span>I will remind you on Sunday</span></li></ul></div>`,
  },
  {
    id: "run",
    ask: "I want to run 10\u00A0km by summer",
    work: [
      {
        doing: "Looking at your week",
        done: "Looked at your week",
      },
      {
        doing: "Asking about your knee",
        done: "Asked about your knee",
      },
      {
        doing: "Making a gentle plan",
        done: "Made a gentle plan",
      },
    ],
    thing: `<div class="thing plan"><p class="figure">10 km by 20 June</p><div class="weeks">${weeks.map((km) => `<i style="--share: ${(km / 30) * 100}%"><span>${km}</span></i>`).join("")}</div><p>Eight weeks, in km a week. Tuesday, Thursday and Sunday are in your calendar, and rain moves them.</p></div>`,
  },
];
