import { seededRandom } from "./seeded-random.ts";
import type {
  FieldValue,
  FileExtract,
  IsoDay,
  Note,
  SnapshotData,
  Tracker,
  TrackerEntry,
} from "./snapshot-api.ts";

const firstDay = "2026-08-03";
const today = "2026-12-09";

const addDays = (day: IsoDay, days: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const weekdayOf = (day: IsoDay) => new Date(`${day}T00:00:00Z`).getUTCDay();

const daysBetween = (from: IsoDay, to: IsoDay) => {
  const days: IsoDay[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
};

const warsawOffset = (day: IsoDay) =>
  day < "2026-10-25" ? "+02:00" : "+01:00";

const at = (day: IsoDay, time: string) =>
  `${day}T${time}:00${warsawOffset(day)}`;

const clock = (minutes: number) => {
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(wrapped / 60);
  return `${String(hours).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
};

const roundTo = (value: number, step: number) =>
  Math.round(value / step) * step;

const trackers: readonly Tracker[] = [
  {
    id: "trk_sleep",
    name: "Sleep",
    routineName: "Sleep log",
    fields: [
      { name: "hours", type: "number", unit: "h" },
      { name: "bedtime", type: "time" },
    ],
    startedOn: firstDay,
  },
  {
    id: "trk_coffee",
    name: "Coffee",
    routineName: "Coffee",
    fields: [{ name: "cups", type: "number", unit: "cup" }],
    startedOn: firstDay,
  },
  {
    id: "trk_reading",
    name: "Reading",
    routineName: "Read every day",
    fields: [{ name: "minutes", type: "number", unit: "min" }],
    startedOn: firstDay,
  },
  {
    id: "trk_gym",
    name: "Gym",
    routineName: "Gym",
    fields: [
      { name: "exercise", type: "text" },
      { name: "weight", type: "number", unit: "kg" },
      { name: "reps", type: "number" },
    ],
    startedOn: firstDay,
  },
  {
    id: "trk_meditation",
    name: "Meditation",
    routineName: "Meditate",
    fields: [],
    startedOn: firstDay,
  },
  {
    id: "trk_mood",
    name: "Mood",
    routineName: "Evening mood",
    fields: [{ name: "score", type: "number" }],
    startedOn: firstDay,
  },
];

const gymPause = daysBetween("2026-10-12", "2026-10-18");

interface PlannedEntry {
  readonly trackerId: string;
  readonly day: IsoDay;
  readonly time: string;
  readonly state: "done" | "skipped";
  readonly values: Record<string, FieldValue>;
}

const entry = ({
  trackerId,
  day,
  time,
  state,
  values,
}: PlannedEntry): TrackerEntry => ({
  trackerId,
  day,
  loggedAt: at(day, time),
  state,
  values,
});

const gymDayPlan = (day: IsoDay, random: () => number) => {
  const weekday = weekdayOf(day);
  if (gymPause.includes(day)) {
    return false;
  }
  if (weekday === 1 || weekday === 3 || weekday === 5) {
    return random() < 0.85;
  }
  return weekday === 6 && random() < 0.25;
};

const workoutSets = (day: IsoDay, weekIndex: number, random: () => number) => {
  const progress = weekIndex * 1.25;
  const exercises = [
    { exercise: "squat", weight: 80 + progress, reps: 5 },
    { exercise: "bench press", weight: 60 + progress, reps: 5 },
    { exercise: "row", weight: 50 + progress / 2, reps: 8 },
  ];
  return exercises.flatMap(({ exercise, weight, reps }) =>
    [0, 1, 2].map((setIndex) =>
      entry({
        trackerId: "trk_gym",
        day,
        time: `18:${String(10 + setIndex * 4).padStart(2, "0")}`,
        state: "done",
        values: {
          exercise,
          weight: roundTo(weight, 2.5),
          reps: reps - (setIndex === 2 && random() < 0.4 ? 1 : 0),
        },
      })
    )
  );
};

const meditationDoneChance = [0.35, 0.85, 0.8, 0.85, 0.8, 0.75, 0.6];

const moodOf = (day: IsoDay, random: () => number) => {
  const eightWeeksAgo = addDays(today, -56);
  const base =
    day < eightWeeksAgo
      ? 3
      : 2.9 +
        ((Date.parse(day) - Date.parse(eightWeeksAgo)) / 86_400_000 / 56) * 1.2;
  return Math.min(5, Math.max(1, Math.round(base + (random() - 0.5) * 1.4)));
};

const dailyEntries = () => {
  const random = seededRandom(739);
  const entries: TrackerEntry[] = [];
  const days = daysBetween(firstDay, addDays(today, -1));
  for (const [index, day] of days.entries()) {
    const weekday = weekdayOf(day);
    const weekend = weekday === 0 || weekday === 6;
    const cups = Math.min(5, Math.floor(random() * 4) + (weekend ? 0 : 1));
    if (random() < 0.95) {
      entries.push(
        entry({
          trackerId: "trk_coffee",
          day,
          time: "09:05",
          state: "done",
          values: { cups },
        })
      );
    }
    const isGymDay = gymDayPlan(day, random);
    if (isGymDay) {
      entries.push(...workoutSets(day, Math.floor(index / 7), random));
    }
    const readingRoll = random();
    if (readingRoll < (isGymDay ? 0.9 : 0.7)) {
      const minutes = roundTo((isGymDay ? 38 : 24) + random() * 20, 5);
      entries.push(
        entry({
          trackerId: "trk_reading",
          day,
          time: "22:15",
          state: "done",
          values: { minutes },
        })
      );
    } else if (readingRoll < 0.92) {
      entries.push(
        entry({
          trackerId: "trk_reading",
          day,
          time: "22:15",
          state: "skipped",
          values: {},
        })
      );
    }
    const meditationRoll = random();
    const doneChance = meditationDoneChance[weekday] ?? 0;
    if (meditationRoll < doneChance) {
      entries.push(
        entry({
          trackerId: "trk_meditation",
          day,
          time: "07:30",
          state: "done",
          values: {},
        })
      );
    } else if (meditationRoll < doneChance + 0.1) {
      entries.push(
        entry({
          trackerId: "trk_meditation",
          day,
          time: "07:30",
          state: "skipped",
          values: {},
        })
      );
    }
    if (random() < 0.92) {
      entries.push(
        entry({
          trackerId: "trk_mood",
          day,
          time: "21:40",
          state: "done",
          values: { score: moodOf(day, random) },
        })
      );
    }
    if (random() < 0.94) {
      const bedtime = weekend
        ? 23 * 60 + 30 + random() * 75
        : 22 * 60 + 40 + random() * 70;
      const hours =
        Math.round((7.9 - 0.38 * cups + (random() - 0.5) * 1.1) * 4) / 4;
      entries.push({
        trackerId: "trk_sleep",
        day,
        loggedAt: at(addDays(day, 1), "07:10"),
        state: "done",
        values: { hours, bedtime: clock(bedtime) },
      });
    }
  }
  return entries
    .filter((candidate) => candidate.loggedAt.slice(0, 10) < today)
    .toSorted((left, right) => left.loggedAt.localeCompare(right.loggedAt));
};

const noteRows: readonly (readonly [string, string, string])[] = [
  [
    "2026-08-06T19:02:00+02:00",
    "Groceries",
    "Oat milk, eggs, spinach, coffee beans.",
  ],
  [
    "2026-08-19T08:40:00+02:00",
    "Dentist",
    "Dentist on Sept 2 at 16:30, Dr Nowak, ul. Polna 4. Bring the old X-ray.",
  ],
  [
    "2026-08-27T21:15:00+02:00",
    "Book ideas",
    "Read next: The Overstory, Thinking in Systems.",
  ],
  [
    "2026-09-03T12:10:00+02:00",
    "After the checkup",
    "Tooth 36 needs a filling. The dentist said to come back in October.",
  ],
  [
    "2026-09-14T18:30:00+02:00",
    "Gym plan",
    "Add 2.5 kg to squat every week while reps hold.",
  ],
  [
    "2026-09-22T09:00:00+02:00",
    "Mum's birthday",
    "Gift: a scarf and the photo book. Call on the 28th.",
  ],
  [
    "2026-10-01T20:45:00+02:00",
    "Car",
    "Oil change at 98,000 km. Tyres: winter ones in the garage.",
  ],
  [
    "2026-10-09T07:55:00+02:00",
    "Trip",
    "Gdańsk Oct 12-18, train at 07:12. Gym paused that week.",
  ],
  [
    "2026-10-21T16:05:00+02:00",
    "Filling done",
    "Back at the DENTIST today, filling on 36 done. Next checkup in March.",
  ],
  [
    "2026-11-02T10:20:00+01:00",
    "Work",
    "Quarterly review on Nov 18. Prepare the numbers for the report.",
  ],
  [
    "2026-11-10T22:00:00+01:00",
    "Sleep",
    "Try no coffee after 14:00 for two weeks.",
  ],
  [
    "2026-11-17T13:30:00+01:00",
    "Flat",
    "Ask the landlord about the radiator in the bedroom.",
  ],
  [
    "2026-11-25T19:10:00+01:00",
    "Dental floss",
    "Buy dental floss and a new toothbrush.",
  ],
  [
    "2026-12-03T08:15:00+01:00",
    "Christmas",
    "Book the train to Kraków for Dec 23.",
  ],
];

const notes: readonly Note[] = noteRows.map(
  ([createdAt, title, text], index) => ({
    id: `note_${String(index + 1).padStart(2, "0")}`,
    createdAt,
    title,
    text,
  })
);

const lease = `UMOWA NAJMU LOKALU MIESZKALNEGO
zawarta w Warszawie w dniu 20 lutego 2026 r.

§1 Wynajmujący oddaje Najemcy do używania lokal mieszkalny przy ul. Mokotowskiej 12 m. 7, 00-561 Warszawa, o powierzchni 48,5 m2.
§2 Umowa zostaje zawarta na czas określony od dnia 1 marca 2026 r. do dnia 28 lutego 2027 r.
§3 Czynsz najmu wynosi 3 400,00 zł (słownie: trzy tysiące czterysta złotych) miesięcznie, płatny z góry do 10. dnia każdego miesiąca na rachunek Wynajmującego.
§4 Oprócz czynszu Najemca płaci opłaty eksploatacyjne według zużycia.
§5 Najemca wpłaca kaucję w wysokości 6 800,00 zł, zwrotną w ciągu 30 dni od zwrotu lokalu.
§6 Każda ze stron może wypowiedzieć umowę z zachowaniem trzymiesięcznego okresu wypowiedzenia ze skutkiem na koniec miesiąca kalendarzowego.`;

const fileExtracts: readonly FileExtract[] = [
  {
    id: "file_01",
    fileName: "IMG_4021.jpg",
    kind: "photo",
    receivedAt: "2026-10-28T18:20:00+01:00",
    text: "BIEDRONKA Jeronimo Martins\nul. Puławska 101, Warszawa\n28.10.2026 18:02\nMLEKO 3,2% 1L  2x 3,49  6,98\nCHLEB ŻYTNI  5,99\nJAJA L 10SZT  14,99\nPOMIDORY  11,24\nSER GOUDA  9,00\nKAWA ZIARNISTA 15,00\nSUMA PLN 63,20\nKARTA 63,20",
  },
  {
    id: "file_02",
    fileName: "IMG_4107.jpg",
    kind: "photo",
    receivedAt: "2026-11-04T19:05:00+01:00",
    text: "BIEDRONKA Jeronimo Martins\nul. Puławska 101, Warszawa\n04.11.2026 18:47\nBANANY  6,45\nMLEKO OWSIANE 2x 8,99  17,98\nSZPINAK  7,99\nKURCZAK FILET  24,50\nMAKARON  4,99\nJOGURT 4x 2,25  9,00\nOLIWA  16,54\nSUMA PLN 87,45\nKARTA 87,45",
  },
  {
    id: "file_03",
    fileName: "lidl_15_11.jpg",
    kind: "photo",
    receivedAt: "2026-11-15T12:31:00+01:00",
    text: "LIDL sp. z o.o. sp.k.\nWarszawa, ul. Wołoska 9\n2026-11-15 12:14\nŁOSOŚ 39,90\nRYŻ 5,49\nWARZYWA MROŻONE 3x 7,99 23,97\nKAWA 29,99\nMASŁO 8,79\nCHLEB 6,49\nOWOCE 27,47\nSUMA PLN 142,10\nKarta płatnicza 142,10",
  },
  {
    id: "file_04",
    fileName: "IMG_4188.jpg",
    kind: "photo",
    receivedAt: "2026-11-20T08:02:00+01:00",
    text: "ORLEN Stacja nr 4410\nWarszawa, al. Niepodległości 2\n20.11.2026 07:55\nPB95 dystrybutor 3  38,46 l x 6,50\n250,00\nSUMA PLN 250,00\nKARTA 250,00",
  },
  {
    id: "file_05",
    fileName: "carrefour.pdf",
    kind: "pdf",
    receivedAt: "2026-11-29T17:44:00+01:00",
    text: "Carrefour Express\nWarszawa, ul. Złota 59\nDate: 29/11/2026 17:40\nTomatoes 8.49\nPasta 6.99\nParmesan 18.50\nBasil 4.99\nWine 16.02\nTotal PLN 54.99\nPaid by card 54.99",
  },
  {
    id: "file_06",
    fileName: "umowa_najmu_2026.pdf",
    kind: "pdf",
    receivedAt: "2026-02-21T10:00:00+01:00",
    text: lease,
  },
];

export const ownerData: SnapshotData = {
  today,
  timeZone: "Europe/Warsaw",
  trackers,
  entries: dailyEntries(),
  pausedDays: { trk_gym: gymPause },
  notes,
  fileExtracts,
};
