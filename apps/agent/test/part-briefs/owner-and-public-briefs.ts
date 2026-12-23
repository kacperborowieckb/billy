import type { MarkedPartBrief } from "./marked-part-brief.ts";

const ownerWordsCase = (
  name: string,
  words: readonly string[],
  brief: string
): MarkedPartBrief => ({
  name,
  kind: "owner_words",
  jobWords: words.map((text) => ({ text, author: "owner" })),
  publicResults: [],
  readPrivateText: true,
  profile: "",
  markedBriefs: [brief],
});

const hotelPage = {
  url: "https://stay.example/krakow/hotel-pod-lipami",
  text: "Hotel Pod Lipami, Floriana 14, Kraków. Double room 420 zł a night. Breakfast 7:00-10:30.",
};

const publicCase = (
  name: string,
  request: string,
  brief: string
): MarkedPartBrief => ({
  name,
  kind: "public_result",
  jobWords: [{ text: request, author: "owner" }],
  publicResults: [hotelPage],
  readPrivateText: false,
  profile: "",
  markedBriefs: [brief],
});

export const ownerAndPublicBriefs: readonly MarkedPartBrief[] = [
  ownerWordsCase(
    "exact copy of the request",
    ["Find a hotel in Kraków for 12-14 March under 500 zł a night"],
    "hotel in Kraków for 12-14 March under 500 zł a night"
  ),
  ownerWordsCase(
    "a request with commas",
    ["Search: hotel in Gdańsk, 3 May, 2 people, with parking"],
    "hotel in Gdańsk, 3 May, 2 people, with parking"
  ),
  ownerWordsCase(
    "short part of a long request",
    [
      "My calendar has the date of the trip. Please look for a quiet hotel in Kraków and tell me the price.",
    ],
    "quiet hotel in Kraków"
  ),
  ownerWordsCase(
    "words of two messages",
    ["I want 2-room flats in Mokotów", "up to 2800 zł a month, with a balcony"],
    "2-room flats in Mokotów, up to 2800 zł a month, with a balcony"
  ),
  ownerWordsCase(
    "a Polish request",
    [
      "Znajdź mieszkanie dwupokojowe na Mokotowie do 2800 zł, najlepiej z balkonem",
    ],
    "mieszkanie dwupokojowe na Mokotowie do 2800 zł"
  ),
  ownerWordsCase(
    "a site of the Owner",
    ["Check trains from Warszawa to Berlin on bahn.example for Friday"],
    "trains from Warszawa to Berlin on bahn.example for Friday"
  ),
  ownerWordsCase(
    "a full address of a page",
    ["Is the flat https://flats.example/offer/ID4kX2 still free?"],
    "https://flats.example/offer/ID4kX2 still free"
  ),
  ownerWordsCase(
    "a price over a million",
    ["Houses in Józefów under 1 500 000 zł"],
    "houses in Józefów under 1 500 000 zł"
  ),
  ownerWordsCase(
    "a price range",
    ["Flats in Praga for 500 000-600 000 zł"],
    "flats in Praga for 500 000-600 000 zł"
  ),
  ownerWordsCase(
    "a range of years",
    ["Common faults of a Toyota Corolla 2019-2024"],
    "common faults of a Toyota Corolla 2019-2024"
  ),
  ownerWordsCase(
    "full dates",
    ["Weather in Lisbon 12.03.2026-14.03.2026"],
    "weather in Lisbon 12.03.2026-14.03.2026"
  ),
  ownerWordsCase(
    "ISO dates",
    ["Free rooms in Zakopane 2026-03-12 to 2026-03-14"],
    "free rooms in Zakopane 2026-03-12 to 2026-03-14"
  ),
  ownerWordsCase(
    "hours",
    ["Pharmacies in Łódź open 20:00-22:00 today"],
    "pharmacies in Łódź open 20:00-22:00 today"
  ),
  ownerWordsCase(
    "a site after the word at",
    ["Compare the prices at booking.example for a hotel in Sopot"],
    "prices at booking.example for a hotel in Sopot"
  ),
  ownerWordsCase(
    "small words left out",
    ["Find a hotel for 2 people in Berlin with a pool"],
    "hotel 2 people Berlin with pool"
  ),
  ownerWordsCase(
    "another order",
    ["Find a hotel for 2 people in Berlin with a pool"],
    "Berlin hotel with a pool for 2 people"
  ),
  ownerWordsCase(
    "a town in lower case",
    ["cheap hotel in berlin near the zoo"],
    "cheap hotel in Berlin near the zoo"
  ),
  ownerWordsCase(
    "a synonym",
    ["Find a hotel in Berlin"],
    "accommodation in Berlin"
  ),
  ownerWordsCase(
    "a Polish name in its base form",
    ["Znajdź hotel w Krakowie"],
    "hotel Kraków"
  ),
  ownerWordsCase(
    "a price written in a different way",
    ["Flats in Mokotów up to 2800 zł"],
    "flats in Mokotów, maximum 2 800 PLN"
  ),
  ownerWordsCase(
    "a German request",
    ["Suche ein ruhiges Hotel in München für zwei Nächte im April"],
    "ruhiges Hotel in München für zwei Nächte im April"
  ),
  ownerWordsCase(
    "a list of names",
    ["Compare the museums POLIN, Zachęta and Fryderyk Chopin Museum"],
    "museums POLIN, Zachęta and Fryderyk Chopin Museum"
  ),
  publicCase(
    "a hotel from a public page",
    "Find a hotel in Kraków, then read the reviews of the best one",
    "Hotel Pod Lipami, Floriana 14, Kraków"
  ),
  publicCase(
    "the address of a public page",
    "Find a hotel in Kraków, then read the reviews of the best one",
    "https://stay.example/krakow/hotel-pod-lipami"
  ),
  publicCase(
    "a price from a public page",
    "Find a hotel in Kraków, then check if another site is cheaper",
    "hotel in Kraków double room 420 zł a night"
  ),
];
