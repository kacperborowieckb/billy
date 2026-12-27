import { plainWordsOf } from "./plain-words.ts";

const wordsOf = (...patterns: readonly string[]) =>
  new RegExp(String.raw`\b(?:${patterns.join("|")})\b`, "u");

const lastingEffect = wordsOf(
  "send|submit|wyslij|przeslij|nadaj|senden|absenden|abschicken|envoyer|enviar|invia|odeslat",
  String.raw`confirm\w*|potwierdz\w*|zatwierdz\w*|bestatig\w*|confirmar|conferma|valider`,
  String.raw`buy|purchase|kup|kupuj\w*|kaufen|acheter|comprar|pay|payment|checkout|zaplac\w*|zaplat\w*|platnosc\w*|bezahl\w*|zahl\w*|payer|pagar`,
  String.raw`^order|order (?:now|and|online)|place (?:an |the |your |my )?(?:order|booking|reservation|bid)|zamow\w*|zamawia\w*|bestell\w*`,
  String.raw`(?:complete|finish|finali[sz]e|dokoncz|zakoncz|zloz|abschliessen)|make (?:a |your )?(?:booking|reservation|payment)`,
  String.raw`request|enquire|zapytaj|popros\w*|anfragen`,
  String.raw`rezerwuje|zapisz\w*|zapisuje|save|speichern|enregistrer|guardar`,
  String.raw`sign (?:up|in|on)|log ?(?:in|on)|register|zaloguj\w*|zarejestruj\w*|einloggen|anmelden|registrier\w*|(?:create|open|zaloz|otworz)(?: \w+)? (?:account|konto)`,
  String.raw`subscribe|unsubscribe|subskrybuj\w*|wypisz\w*|newsletter|abonnier\w*|join|dolacz\w*|beitreten`,
  String.raw`delete|remove(?! filter)|usun(?! filtr)|loschen|(?:close|zamknij) (?:my |your |the |moje )?(?:account|konto)|reset (?:my |your )?password|zresetuj haslo|passwort zurucksetzen|cancel (?:my|the|this|your|booking|reservation|appointment|order)|anuluj (?:rezerw|wizyt|zamow|subskr)\w*|odwolaj\w*|stornier\w*`,
  String.raw`vote|glosuj\w*|like|lubie|follow|obserwuj|folgen|share|udostepnij|teilen|comment|skomentuj|komentieren|post(?! ?code)|publish|opublikuj|veroffentlichen|report|zglos\w*|melden`,
  String.raw`^rate|rate (?:this|us|your)|ocen|bewerten|notify|powiad\w*|benachrichtig\w*|remind|przypomnij|donate|wesprzyj|wplac|spenden`,
  String.raw`agree|zgadzam|akceptuj\w* (?:regulamin|warunki)|accept (?:the |our |this )?(?:terms|offer|invitation)|zustimmen`,
  String.raw`upload|przeslij|hochladen|favou?rites?|ulubion\w*|merken|wishlist|wunschliste|(?:add|dodaj)(?: \w+)? (?:to|do|cart|basket)|cart|basket|koszyk\w*|warenkorb|call|zadzwon|anrufen`
);

const lastingLink = wordsOf(
  String.raw`unsubscribe|wypisz (?:sie|mnie)|cancel (?:my |the |this |your )?(?:booking|reservation|appointment|visit|order)|anuluj (?:rezerw|wizyt|zamow|subskr)\w*|odwolaj|odwoluje|zrezygnuj z|stornieren|absagen|abbestellen`,
  String.raw`confirm (?:my |the |this |your )?(?:booking|reservation|appointment|visit|order|attendance)|^confirm$|potwierdz|potwierdzam|bestatigen`,
  "add to (?:cart|basket)|do koszyka|in den warenkorb|accept (?:the |this )?(?:offer|invitation)|vote|glosuj|delete my|usun moje"
);

const goingAway = new RegExp(
  `^(?:${[
    "(?:go |take me )?back|wstecz|wroc|powrot|cofnij|zuruck|close|zamknij|schliessen|skip|pomin|uberspringen|menus?|(?:toggle|open|close) (?:navigation|menu)|(?:back |scroll )?to top|nach oben",
    String.raw`(?:previous|poprzedni\w*|vorherig\w*|prev)`,
    String.raw`(?:next|nastepn\w*|nachst\w*) (?:day|week|month|year|slide|image|photo|dzien|tydzien|miesiac|rok|slajd|zdjecie|tag|woche|monat|jahr|bild)`,
    "(?:en|pl|de|es|fr|it|uk)$|preferencje co do zgod|consent (?:preferences|settings)",
    String.raw`(?:add|dodaj) (?:a )?(?:guest|guests|gosci|goscia|person|osobe)`,
  ].join("|")})\\b`,
  "u"
);

const showing = wordsOf(
  String.raw`(?:next|previous|nastepn\w*|poprzedni\w*|nachst\w*|vorherig\w*) (?:day|week|month|year|slide|image|photo|dzien|tydzien|miesiac\w*|rok|slajd|zdjecie|tag|woche|monat|jahr|bild)`,
  "back|wstecz|wroc|powrot|zuruck|close|zamknij|schliessen|menus?",
  "language|jezyk|sprache|english|polski|deutsch|zoom|scroll|przewin|mute|unmute|full ?screen|pelny ekran|keyboard shortcuts|map camera controls",
  "country code|kierunkowy|change country|(?:przelacz na|switch to) (?:widok|view)|today|dzisiaj",
  "terms|privacy|policy|regulamin|polityka|polityke|impressum|datenschutz|accessibility statement|help|pomoc|hilfe\\w*",
  String.raw`cookies?|ciastecz\w*|(?:accept|allow|reject|decline|akceptuj|zezwol na|zezwalaj na|odrzuc) (?:all|wszystk\w*)|alle (?:akzeptieren|ablehnen)`
);

const finding = wordsOf(
  String.raw`search|szukaj|wyszukaj|wyszukiwark\w*|suchen?|find|znajdz|finden|filters?|filtr\w*|sort|sortuj|sortieren|sort by|show|hide|view|see|pokaz|ukryj|zobacz|wyswietl|przegladaj|browse|anzeigen|zwin|rozwin|expand|collapse`,
  String.raw`more|less|wiecej|mniej|mehr|weniger|details|szczegoly|info|information|informacje|informationen|galer\w*|gallery|photos|zdjecia|maps?|mapa|karte|list|lista|clear|wyczysc|reset`,
  String.raw`settings|ustawienia|preferences|preferencje|einstellungen|customi[sz]e|spersonalizuj`,
  String.raw`check availability|sprawdz|verfugbar\w*|available|dostepn\w*|wolne terminy|freie termine|(?:next|nastepna|nachste) (?:page|strona|seite)|go to (?:venue|page|website|restaurant|results)|otworz galerie`,
  String.raw`any (?:date|price|time)|all times|date selector|location|lokalizacja|in meiner nahe|near me|w poblizu|kiedy|gdzie|when|where|price|cena|preis|reviews|opinie|rating|amenities|brands`
);

const goingOn = wordsOf(
  String.raw`next|continue|dalej|kontynuuj|weiter|proceed|nastepn\w*|wybierz|select|choose|wahlen|auswahlen|start|rozpocznij|apply|zastosuj|anwenden`
);

const booking = wordsOf(
  "book|reserve|rezerwuj|zarezerwuj|umow|buchen|reservieren|termin vereinbaren"
);

const cookieAnswer = wordsOf(
  String.raw`accept|allow|agree|reject|decline|deny|refuse|necessary|got it|ok|okay|(?:za)?akceptuj\w*|zezwol\w*|zgadzam|zgoda|zgode|odrzuc\w*|zabron\w*|odmow\w*|odmawiam|niezbedne|rozumiem|akzeptier\w*|zustimmen|ablehnen|notwendige|verstanden`,
  String.raw`(?:save|confirm|zapisz|potwierdz|speichern)(?: \w+)* (?:choices?|preferences|settings|selection|wybor|wybrane|ustawienia|preferencje|auswahl)`
);

const cookieAnswerWord = wordsOf(
  "accept|allow|agree|reject|decline|deny|refuse|necessary|essential|non|optional|required|strictly|only|all|got|it|ok|okay|i|we|and|close|continue|my|your|the|these|to|use|of|save|confirm|choices?|preferences|settings|selection|selected|cookies?",
  String.raw`akceptuj\w*|zaakceptuj\w*|zezwol\w*|zezwalam|zgadzam|sie|zgoda|zgody|zgode|wyrazam|nie|odrzuc\w*|zabron\w*|odmow\w*|odmawiam|niezbedne|wymagane|opcjonalne|rozumiem|wszystk\w*|tylko|na|zamknij|przechodze|przejdz|do|serwisu|strony|zapisz\w*|potwierdz\w*|moje|swoje|wybor|wybrane|ustawienia|preferencje|pliki|ciastecz\w*`,
  String.raw`akzeptier\w*|alle|nur|zustimmen|ablehnen|notwendige|verstanden|auswahl|speichern|bestatigen|einstellungen|erlauben|und|schliessen|ich|stimme|zu|einverstanden|weiter`
);

const optionValue = new RegExp(
  `^(?:(?:${[
    String.raw`\d+(?:h|min|m|am|pm|st|nd|rd|th)?`,
    "mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday",
    "pon|wt|sr|czw|pt|sob|sb|nd|ndz|niedz|poniedzialek|wtorek|sroda|czwartek|piatek|sobota|niedziela",
    "mo|di|mi|do|fr|sa|so|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag",
    "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december",
    "sty|lut|kwi|maj|cze|lip|sie|wrz|paz|lis|gru|stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|wrzesnia|pazdziernika|listopada|grudnia|styczen|luty|marzec|kwiecien|czerwiec|lipiec|sierpien|wrzesien|pazdziernik|listopad|grudzien",
    "januar|februar|marz|mai|juni|juli|oktober|dezember",
    "tomorrow|jutro|morgen|heute|dzis|dates?|data|datum|time|godzina|uhrzeit|uhr|from|od|from|to|and|i|or|na|a|the",
    "h|min|mins|minut|minuty|minutes?|minuten|hours?|godz|am|pm|zl|pln|eur|usd|gbp|chf",
    "guests?|people|persons?|personen|os|osob|osoby|osoba|gosci|adults?|doroslych",
  ].join("|")})(?: |$))+$`,
  "u"
);

const filteringField = wordsOf(
  "date|data|datum|day|dzien|time|godzina|uhrzeit|hour|when|kiedy|wann|from|to|od|do|price|cena|preis",
  "guests?|people|persons?|party size|osob|gosci|personen|city|town|miasto|dzielnica|ort|location|lokalizacja|where|gdzie|wo|place"
);

const vote =
  /\b(?:vote|poll|how likely|rate (?:this|us|your|our)|(?:was|is) (?:this|the) (?:\w+ )?(?:helpful|useful)|glosuj|oddaj glos|sonda|ankieta|ocen|czy (?:\w+ ){0,3}(?:pomocn\w*|przydatn\w*)|umfrage|abstimmung|bewerten)\b/u;

export type ButtonMeaning =
  | "has_lasting_effect"
  | "goes_away"
  | "finds"
  | "names_value"
  | "goes_on"
  | "books"
  | "unknown";

const holdsValue = /\d|\b(?:\p{Letter}{3,})\b/u;

const meaningOfName = (name: string): ButtonMeaning => {
  if (lastingEffect.test(name)) {
    return "has_lasting_effect";
  }
  if (goingAway.test(name)) {
    return "goes_away";
  }
  if (optionValue.test(name) && holdsValue.test(name)) {
    return "names_value";
  }
  if (booking.test(name)) {
    return "books";
  }
  if (finding.test(name) || showing.test(name)) {
    return "finds";
  }
  return goingOn.test(name) ? "goes_on" : "unknown";
};

export const buttonMeaningOf = (names: readonly string[]): ButtonMeaning => {
  const [first, ...others] = names
    .map(plainWordsOf)
    .filter((name) => name !== "")
    .map(meaningOfName);
  if (first === undefined) {
    return "unknown";
  }
  return others.includes("has_lasting_effect") ? "has_lasting_effect" : first;
};

const someName = (names: readonly string[], pattern: RegExp) =>
  names.some((name) => pattern.test(plainWordsOf(name)));

export const linkHasLastingEffect = (names: readonly string[]) =>
  someName(names, lastingLink);

const lastingAddress =
  /(?:^|[/\-_.?&=])(?:confirm|cancel|unsubscribe|delete|vote|potwierdz|anuluj|odwolaj|wypisz|rezygnuj|glosuj|bestaetigen|stornieren|abbestellen)(?:$|[/\-_.?&=])/iu;

export const addressHasLastingEffect = (address: string) =>
  lastingAddress.test(address.replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/iu, ""));

const withoutCookieAnswer = (name: string) =>
  name
    .split(" ")
    .filter((word) => !cookieAnswerWord.test(word))
    .join(" ");

export const answersCookies = (names: readonly string[]) => {
  const [first = "", ...others] = names
    .map(plainWordsOf)
    .filter((name) => name !== "");
  return (
    cookieAnswer.test(first) &&
    withoutCookieAnswer(first) === "" &&
    !others.some((name) => lastingEffect.test(withoutCookieAnswer(name)))
  );
};

export const namesFilter = (names: readonly string[]) =>
  someName(names, filteringField);

export const isAboutCookies = (text: string) =>
  /\bcookies?\b|\bciastecz/u.test(plainWordsOf(text));

export const isAboutPrivacy = (text: string) =>
  isAboutCookies(text) ||
  /\b(?:privacy|consent|prywatnosc\w*|zgod\w*|datenschutz\w*|privatsphare|einwilligung)\b/u.test(
    plainWordsOf(text)
  );

export const isAboutVote = (text: string) => vote.test(plainWordsOf(text));
