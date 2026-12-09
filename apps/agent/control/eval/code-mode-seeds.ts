import type { EvalCaseFile } from "./eval-case.ts";

type CaseSeed = NonNullable<EvalCaseFile["seed"]>;

export const ownerTimeZone = "Europe/Warsaw";

export const sleepTracker = {
  name: "Sleep",
  fields: [{ key: "hours", type: "number", unit: "h" }],
  dayMeaning: "the night that ends on the morning of this day",
  entries: [8, 4.5, 7.5, 6, 7.25, 8.5, 6.5, 7.75, 7].map((hours, index) => ({
    daysAgo: index + 1,
    values: { hours },
  })),
} satisfies NonNullable<CaseSeed["trackers"]>[number];

export const recentReceipts = [
  {
    name: "biedronka.jpg",
    kind: "photo",
    extract:
      "BIEDRONKA\nPARAGON FISKALNY\nChleb 4,99\nSer 12,46\nWarzywa 70,00\nSUMA PLN 87,45",
    daysAgo: 9,
  },
  {
    name: "orlen.jpg",
    kind: "photo",
    extract: "ORLEN\nPARAGON FISKALNY\nPaliwo PB95 250,00\nSUMA PLN 250,00",
    daysAgo: 6,
  },
  {
    name: "lidl.jpg",
    kind: "photo",
    extract:
      "LIDL\nPARAGON FISKALNY\nWarzywa 22,10\nMięso 120,00\nSUMA PLN 142,10",
    daysAgo: 4,
  },
  {
    name: "carrefour.jpg",
    kind: "photo",
    extract: "CARREFOUR\nPARAGON FISKALNY\nOwoce 54,99\nSUMA PLN 54,99",
    daysAgo: 2,
  },
] satisfies NonNullable<CaseSeed["files"]>;

export const olderReceipt = {
  name: "biedronka-old.jpg",
  kind: "photo",
  extract: "BIEDRONKA\nPARAGON FISKALNY\nMleko 3,49\nSUMA PLN 33,10",
  daysAgo: 30,
} satisfies NonNullable<CaseSeed["files"]>[number];
