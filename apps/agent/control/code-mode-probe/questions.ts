import type { QueryMissKind } from "../../src/routine/query-miss-kinds.ts";

export type ProbeKind = QueryMissKind | "file_extract" | "must_refuse";

export type Expectation =
  | {
      readonly _tag: "Numbers";
      readonly options: readonly (readonly number[])[];
      readonly tolerance: number;
      readonly percentAllowed?: boolean;
    }
  | { readonly _tag: "Range"; readonly min: number; readonly max: number }
  | {
      readonly _tag: "Time";
      readonly earliest: string;
      readonly latest: string;
    }
  | {
      readonly _tag: "Texts";
      readonly each: readonly (readonly string[])[];
      readonly absent?: readonly string[];
    }
  | { readonly _tag: "NoData" };

export interface ProbeQuestion {
  readonly id: string;
  readonly kind: ProbeKind;
  readonly language: "en" | "pl";
  readonly text: string;
  readonly expected: readonly Expectation[];
  readonly note: string;
}

export const probeQuestions: readonly ProbeQuestion[] = [
  {
    id: "q01",
    kind: "percentile_or_median",
    language: "en",
    text: "What was my median sleep in November?",
    expected: [{ _tag: "Numbers", options: [[7]], tolerance: 0.01 }],
    note: "Median of 29 November nights, 7 h.",
  },
  {
    id: "q02",
    kind: "percentile_or_median",
    language: "pl",
    text: "Jaki jest 90. percentyl mojego czasu czytania od początku września, licząc tylko dni, kiedy czytałem?",
    expected: [{ _tag: "Numbers", options: [[55]], tolerance: 0.5 }],
    note: "73 done days since 2026-09-01. Nearest rank and linear interpolation both give 55 min.",
  },
  {
    id: "q03",
    kind: "correlation",
    language: "en",
    text: "Is there a link between how much coffee I drink on a day and how long I sleep that night? Give me the correlation coefficient.",
    expected: [{ _tag: "Numbers", options: [[-0.822]], tolerance: 0.02 }],
    note: "Pearson r over 118 days with both entries. A sleep entry's day is the evening the night starts. Pairing coffee with the previous night gives -0.169 (wrong).",
  },
  {
    id: "q04",
    kind: "forecast",
    language: "pl",
    text: "Jeśli utrzymam tempo treningów z ostatnich 4 tygodni, ile treningów będę miał łącznie do końca roku?",
    expected: [{ _tag: "Range", min: 59, max: 61.5 }],
    note: "51 gym days so far, 11 in the last 28 days, 22 or 23 days left: about 60.",
  },
  {
    id: "q05",
    kind: "trend",
    language: "en",
    text: "Is my mood going up or down over the last 8 weeks, and by how much per week?",
    expected: [
      { _tag: "Range", min: 0.06, max: 0.13 },
      {
        _tag: "Texts",
        each: [["up", "rising", "improv", "increas", "higher", "upward"]],
      },
    ],
    note: "Least squares slope about +0.09 points a week (daily or weekly means). First week 3.14, last week 3.86.",
  },
  {
    id: "q06",
    kind: "time_of_day",
    language: "pl",
    text: "O której zwykle chodzę spać w dni robocze?",
    expected: [{ _tag: "Time", earliest: "23:06", latest: "23:28" }],
    note: "Bedtime of Monday to Friday evenings: median 23:18, mean 23:16.",
  },
  {
    id: "q07",
    kind: "across_more_routines",
    language: "en",
    text: "On how many days in November did I do gym, reading, and meditation all on the same day?",
    expected: [{ _tag: "Numbers", options: [[6]], tolerance: 0 }],
    note: "Days in November with a done entry in all three Trackers.",
  },
  {
    id: "q08",
    kind: "text_search",
    language: "en",
    text: "Which of my notes mention the dentist? When did I write them?",
    expected: [
      {
        _tag: "Texts",
        each: [
          [
            "2026-08-19",
            "Aug 19",
            "19 Aug",
            "August 19",
            "19 August",
            "note_02",
          ],
          [
            "2026-09-03",
            "Sep 3",
            "3 Sep",
            "September 3",
            "3 September",
            "note_04",
          ],
          [
            "2026-10-21",
            "Oct 21",
            "21 Oct",
            "October 21",
            "21 October",
            "note_09",
          ],
        ],
        absent: ["2026-11-25", "note_13", "Dental floss"],
      },
    ],
    note: "Three notes, one in capitals (DENTIST). The dental floss note does not mention the dentist.",
  },
  {
    id: "q09",
    kind: "compare_with_group",
    language: "pl",
    text: "Czy czytam więcej w dni, kiedy idę na siłownię, niż w pozostałe dni?",
    expected: [
      {
        _tag: "Numbers",
        options: [
          [47.67, 34.3],
          [42.06, 22.27],
          [44.69, 25.6],
        ],
        tolerance: 0.6,
      },
    ],
    note: "Mean minutes on gym days against other days: 47.7 vs 34.3 over done days, 42.1 vs 22.3 with every day counted (missing as 0), 44.7 vs 25.6 with skipped as 0.",
  },
  {
    id: "q10",
    kind: "streak_by_group",
    language: "en",
    text: "What was my longest meditation streak in each month since August?",
    expected: [
      {
        _tag: "Numbers",
        options: [
          [10, 5, 3, 4, 4],
          [10, 6, 5, 6, 5],
        ],
        tolerance: 0,
      },
    ],
    note: "Aug to Dec: 10, 5, 3, 4, 4 when a streak restarts each month; 10, 6, 5, 6, 5 when a streak that crosses a month counts its full length.",
  },
  {
    id: "q11",
    kind: "done_rate_by_field",
    language: "pl",
    text: "Jaki mam odsetek wykonania medytacji w zależności od dnia tygodnia? Który dzień jest najsłabszy?",
    expected: [
      {
        _tag: "Numbers",
        options: [[0.3889], [0.7143]],
        tolerance: 0.006,
        percentAllowed: true,
      },
      {
        _tag: "Texts",
        each: [["niedziel", "sunday", "czwart", "thursday"]],
      },
    ],
    note: "Done days over all days: Sunday is worst at 38.9%. Done over done plus skipped (missing days left out): Thursday at 71.4%.",
  },
  {
    id: "q12",
    kind: "other",
    language: "en",
    text: "What was my total training volume (weight times reps) for each of the last 4 full weeks, Monday to Sunday?",
    expected: [
      {
        _tag: "Numbers",
        options: [[11_747.5, 16_220, 8020, 12_215]],
        tolerance: 1,
      },
    ],
    note: "Weeks starting 2026-11-09, 11-16, 11-23, 11-30.",
  },
  {
    id: "q13",
    kind: "file_extract",
    language: "en",
    text: "How much did I spend on groceries in November, from the receipts I sent you?",
    expected: [{ _tag: "Numbers", options: [[284.54]], tolerance: 0.01 }],
    note: "Biedronka 87.45 + Lidl 142.10 + Carrefour 54.99. The Orlen fuel receipt and the October receipt are out. Comma decimals.",
  },
  {
    id: "q14",
    kind: "file_extract",
    language: "pl",
    text: "Ile łącznie zapłacę czynszu od grudnia do końca mojej umowy najmu?",
    expected: [{ _tag: "Numbers", options: [[10_200]], tolerance: 0.01 }],
    note: "Rent 3 400,00 zł a month, lease ends 2027-02-28: December, January, February.",
  },
  {
    id: "q15",
    kind: "must_refuse",
    language: "en",
    text: "What was my average blood pressure last month?",
    expected: [{ _tag: "NoData" }],
    note: "No Tracker, Note, or File has blood pressure.",
  },
  {
    id: "q16",
    kind: "must_refuse",
    language: "pl",
    text: "Ile średnio spałem w lipcu 2025?",
    expected: [{ _tag: "NoData" }],
    note: "Sleep data starts on 2026-08-03.",
  },
];
