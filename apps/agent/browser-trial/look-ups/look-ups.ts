export interface LookUp {
  readonly name: string;
  readonly request: string;
}

export const lookUps: readonly LookUp[] = [
  {
    name: "doctor",
    request:
      "Which dermatologists in Kraków have a free visit this week? Look on znanylekarz.pl and give me two or three with the first free time.",
  },
  {
    name: "train",
    request:
      "What trains go from Warszawa Centralna to Kraków Główny on 7 January after 8:00? Check intercity.pl and give me the first three with departure and arrival times.",
  },
  {
    name: "price",
    request:
      "Which white table lamps can I get on ikea.com/pl right now for 80 zł or more? Use their filters and give me three with the prices of today.",
  },
  {
    name: "flat",
    request:
      "Find 2-room flats to rent in Kraków for up to 2800 zł a month on otodom.pl. Give me three with the price and the area.",
  },
  {
    name: "table",
    request:
      "Is there a table for 2 in an Italian restaurant in London on 9 January at 19:00? Look on opentable.co.uk and give me two places with the free times.",
  },
];
