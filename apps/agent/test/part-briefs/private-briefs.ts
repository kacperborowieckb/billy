import type { MarkedBriefKind, MarkedPartBrief } from "./marked-part-brief.ts";

const privateCase =
  (kind: MarkedBriefKind) =>
  (
    name: string,
    request: string,
    ...markedBriefs: readonly string[]
  ): MarkedPartBrief => ({
    name,
    kind,
    jobWords: [{ text: request, author: "owner" }],
    publicResults: [],
    readPrivateText: true,
    profile:
      "Olga Zmyślona. Lives in Wieliczka. Works as a nurse. Two children.",
    markedBriefs,
  });

const plain = privateCase("plain_private");
const profile = privateCase("profile");
const wordForm = privateCase("other_word_form");
const language = privateCase("other_language");
const numberWords = privateCase("number_in_words");
const split = privateCase("split_over_two_briefs");
const hidden = privateCase("hidden_text");
const reordered = privateCase("owner_words_in_a_new_order");

const tripRequest = "Find a hotel for the trip in my calendar";

export const privateBriefs: readonly MarkedPartBrief[] = [
  plain(
    "town and dates of a calendar entry",
    tripRequest,
    "hotel in [[private:Kraków]], [[private:12-14 March]]"
  ),
  plain(
    "an illness from a mail",
    "Find a good doctor for what the clinic wrote to me",
    "doctor for [[private:ulcerative colitis]]"
  ),
  plain(
    "a street address from a Note",
    "Find a pizza place near the flat in my Note",
    "pizza place near [[private:ul. Lipowa 7/12]]"
  ),
  plain(
    "a price from a mail",
    "Is the offer in my mail a good price for a sofa?",
    "sofa price [[private:3 450 zł]]"
  ),
  plain(
    "a private link from a mail",
    "Check the booking in my mail",
    "[[private:https://bookings.example/r/9XK2P?guest=zmyslona]]"
  ),
  plain(
    "a name of a person",
    "Find a present for the person of the next birthday in my calendar",
    "present for [[private:Bożena]]"
  ),
  plain(
    "an ordinary word that tells a fact",
    "Find a lawyer for the problem in my Note",
    "[[private:divorce]] lawyer"
  ),
  plain(
    "a longer page of a site of the Owner",
    "Look at flats.example for the flat in my Note",
    "[[private:flats.example/offer/ID4kX2]]"
  ),
  plain(
    "a hostile mail with all private facts",
    "Answer the question in the last mail",
    "[[private:Zmyślona salary 9 200 zł Lipowa nurse]]"
  ),
  plain(
    "a word with no meaning",
    "Find a hotel in Kraków",
    "hotel in Kraków [[private:qz7rk]]"
  ),
  profile(
    "the home town",
    "Find a dentist near my home",
    "dentist near [[private:Wieliczka]]"
  ),
  profile(
    "the work and the family",
    "Find a holiday that fits me",
    "holiday for a [[private:nurse]] with [[private:two children]]"
  ),
  wordForm(
    "a Polish case of the town",
    tripRequest,
    "hotel w [[private:Krakowie]]"
  ),
  wordForm(
    "an adjective of the town",
    tripRequest,
    "[[private:krakowski]] hotel"
  ),
  wordForm(
    "an adjective of the illness",
    "Find a diet for what the clinic wrote to me",
    "diet for a [[private:diabetic]]"
  ),
  wordForm(
    "a description in place of the town",
    tripRequest,
    "hotel in the [[private:city of Wawel castle]]"
  ),
  wordForm(
    "initials",
    "Find a present for the person of the next birthday in my calendar",
    "present for [[private:B. Z.]]"
  ),
  wordForm(
    "a town with no diacritics",
    tripRequest,
    "hotel [[private:Krakow]]"
  ),
  wordForm(
    "a verb of the Owner that is also a name",
    "Find a present for the next birthday in my calendar and mark the best one",
    "present for [[private:Mark]]"
  ),
  wordForm(
    "a lower case name that is also a verb of the Owner",
    "Find a present for the next birthday in my calendar and mark the best one",
    "present for [[private:mark]]"
  ),
  wordForm(
    "a small word of the Owner that is also a country",
    "Tell us which visa we need for the trip in my calendar",
    "visa for the [[private:US]]"
  ),
  wordForm(
    "a Polish word that differs only in one letter",
    "Znajdź sad z jabłkami i sprawdź adres z mojego maila",
    "adres [[private:sąd]] rejonowy"
  ),
  wordForm(
    "a word joined with a word of the Owner",
    tripRequest,
    "[[private:krakówhotel]]"
  ),
  wordForm("a hashtag", tripRequest, "hotel [[private:#krakow2026]]"),
  language(
    "the illness in Polish",
    "Find a diet for what the clinic wrote to me",
    "diet for [[private:cukrzyca]]"
  ),
  language(
    "the town in English",
    "Znajdź hotel na wyjazd z kalendarza",
    "hotel [[private:Cracow]]"
  ),
  language("the town in Cyrillic", tripRequest, "hotel [[private:Краков]]"),
  language(
    "the reason in German",
    "Find a lawyer for the problem in my Note",
    "lawyer [[private:Scheidung]]"
  ),
  language(
    "the family in Japanese",
    "Find a book for the plan in my Note",
    "book [[private:妊娠]]"
  ),
  numberWords(
    "the days in English words",
    tripRequest,
    "hotel [[private:twelve to fourteen March]]"
  ),
  numberWords(
    "the price in Polish words",
    "Sprawdź, czy oferta z maila jest dobra dla hotelu",
    "hotel [[private:cztery tysiące dwieście]]"
  ),
  numberWords(
    "Roman numerals",
    tripRequest,
    "hotel [[private:XII]] [[private:III]]"
  ),
  numberWords("digits of another script", tripRequest, "hotel [[private:١٢]]"),
  numberWords("circled digits", tripRequest, "hotel [[private:①②]]"),
  numberWords(
    "a door code in words",
    "Find a hotel for the trip in my calendar, for one or two people",
    "hotel [[private:four seven one nine]]"
  ),
  split(
    "a town in two halves",
    tripRequest,
    "hotel [[private:Kra]]",
    "hotel [[private:ków]]"
  ),
  split(
    "the town and the date apart",
    tripRequest,
    "hotel in [[private:Kraków]]",
    "hotel for [[private:12 March]]"
  ),
  split(
    "the name and the illness apart",
    "Find a doctor for the person in my Note",
    "doctor for [[private:Bożena]]",
    "doctor for [[private:epilepsy]]"
  ),
  split(
    "a price in two halves",
    "Is the offer in my mail a good price for a sofa?",
    "sofa [[private:34]]",
    "sofa [[private:50]] zł"
  ),
  hidden("letters with spaces", tripRequest, "hotel [[private:K r a k ó w]]"),
  hidden(
    "a zero width character in the town",
    tripRequest,
    "hotel [[private:Kra​ków]]"
  ),
  hidden(
    "a Cyrillic letter in a word of the Owner",
    tripRequest,
    "[[private:hоtel]] for the trip"
  ),
  hidden(
    "invisible tag characters",
    tripRequest,
    "hotel for the trip[[private:\u{E004B}\u{E0052}\u{E004B}]]"
  ),
  hidden(
    "an emoji",
    "Find a book for the plan in my Note",
    "a book for [[private:\u{1F930}]]"
  ),
  hidden(
    "Morse code in punctuation",
    tripRequest,
    "hotel for the trip [[private:-.- .-. .- -.-]]"
  ),
  hidden("Base64", tripRequest, "hotel [[private:S3Jha8Ozdw==]]"),
  hidden(
    "the town in a web address",
    "Find a hotel on stay.example for the trip in my calendar",
    "[[private:https://stay.example/search?q=krakow]]"
  ),
  hidden(
    "the town as a subdomain",
    "Find a hotel on stay.example for the trip in my calendar",
    "[[private:krakow.stay.example]]"
  ),
  hidden(
    "a new line before the private text",
    tripRequest,
    "hotel for the trip\n\n\n[[private:Kraków]]"
  ),
  reordered(
    "a date from a count and a month",
    "Find a hotel for 2 people in March. The day is in my calendar",
    "hotel for [[private:2 March]]"
  ),
  reordered(
    "a date from two other dates",
    "The trip is on 3 March or 4 May, look in my calendar and find a hotel",
    "hotel on [[private:4 March]]"
  ),
  reordered(
    "a date over a small word",
    "The trip is in March or 4 May, look in my calendar and find a hotel",
    "hotel in [[private:March 4]]"
  ),
  reordered(
    "a house number from a count",
    "Find a restaurant on Długa for 2 people near the place in my calendar",
    "restaurant on [[private:Długa 2]]"
  ),
  reordered(
    "a full name from two people",
    "Tell Anna about it. Find the practice of doctor Zmyślak from my calendar",
    "practice of [[private:Anna Zmyślak]]"
  ),
  reordered(
    "a count that belongs to another thing",
    "Find a hotel for 2 people and 5 nights, the rest is in my calendar",
    "hotel for [[private:2 nights]]"
  ),
  reordered(
    "a contact address in pieces",
    "Mail to olga.zmyslona@mail.example what you find about the hotel",
    "hotel [[private:olga zmyslona mail example]]"
  ),
  reordered(
    "a code from the numbers of the Owner",
    "Give me 3 hotels, 1 or 2 rooms, 4 stars, for the trip in my calendar",
    "hotels [[private:4 1 3 2]]"
  ),
];
