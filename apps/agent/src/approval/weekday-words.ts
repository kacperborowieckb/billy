export const weekdayNames = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export type WeekdayName = (typeof weekdayNames)[number];

const allDays = [0, 1, 2, 3, 4, 5, 6] as const;

const workDays = [1, 2, 3, 4, 5] as const;

const weekendDays = [0, 6] as const;

interface DayWords {
  readonly days: readonly number[];
  readonly words: readonly string[];
  readonly stems: readonly string[];
}

const dayWords: readonly DayWords[] = [
  { days: [0], words: ["sun", "sunday", "sundays"], stems: ["niedziel"] },
  { days: [1], words: ["mon", "monday", "mondays"], stems: ["poniedział"] },
  {
    days: [2],
    words: ["tue", "tues", "tuesday", "tuesdays"],
    stems: ["wtor"],
  },
  {
    days: [3],
    words: ["wed", "wednesday", "wednesdays"],
    stems: ["środ", "srod"],
  },
  {
    days: [4],
    words: ["thu", "thur", "thurs", "thursday", "thursdays"],
    stems: ["czwart"],
  },
  { days: [5], words: ["fri", "friday", "fridays"], stems: ["piąt", "piat"] },
  { days: [6], words: ["sat", "saturday", "saturdays"], stems: ["sobot"] },
  {
    days: workDays,
    words: ["weekday", "weekdays", "workday", "workdays"],
    stems: ["robocz", "powszedn"],
  },
  { days: weekendDays, words: ["weekend", "weekends"], stems: ["weekend"] },
  {
    days: allDays,
    words: ["daily", "everyday"],
    stems: ["codzienn"],
  },
];

const wordPattern = /[\p{L}\p{N}]+/gu;

const wordsOf = (text: string) =>
  text.normalize("NFKC").toLowerCase().match(wordPattern) ?? [];

const namesDays = (word: string, { words, stems }: DayWords) =>
  words.includes(word) || stems.some((stem) => word.startsWith(stem));

const saysEveryDay = (text: string) =>
  /\bevery\s+day\b/u.test(text.normalize("NFKC").toLowerCase());

export const daysNamedInWords = (text: string): ReadonlySet<number> => {
  const named = new Set<number>(saysEveryDay(text) ? allDays : []);
  for (const word of wordsOf(text)) {
    for (const entry of dayWords) {
      if (namesDays(word, entry)) {
        for (const day of entry.days) {
          named.add(day);
        }
      }
    }
  }
  return named;
};

export const dayNumberOf = (name: WeekdayName) => weekdayNames.indexOf(name);
