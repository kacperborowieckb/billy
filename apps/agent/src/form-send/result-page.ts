import type { BrowserLook } from "../browser/browser-look.ts";
import { plainWordsOf } from "../browser/plain-words.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import { asksForDeposit } from "../prepared-form/form-words.ts";
import { numberOfSaved } from "../prepared-form/saved-path.ts";
import type { SavedElement } from "../prepared-form/saved-path.ts";
import { codeFieldsOf } from "./code-page.ts";

export type PageAnswer =
  | "confirmed"
  | "requested"
  | "asks_code"
  | "unconfirmed";

export interface PageResult {
  readonly answer: PageAnswer;
  readonly lines: readonly string[];
}

const namedDone =
  /\b(?:(?:booking|reservation|order|message|request|appointment|registration) (?:confirmed|received|sent|complete|completed|accepted)|(?:confirmation|booking|reservation|message|order) (?:number|code|no|id)|thank you for (?:your|the) (?:booking|reservation|message|order|request|registration|enquiry|inquiry)|(?:rezerwacj\w*|wiadomosc\w*|zgloszeni\w*|wizyt\w*) (?:potwierdzon\w*|przyjet\w*|wyslan\w*|zapisan\w*)|numer (?:rezerwacji|potwierdzenia|zgloszenia|zamowienia)|dziekujemy za (?:\w+ )?(?:rezerwacj\w*|wiadomosc\w*|zgloszeni\w*|zamowieni\w*)|(?:buchungs|bestatigungs|reservierungs)nummer|(?:vielen )?dank fur (?:ihre|deine) (?:\w+ )?(?:buchung|reservierung|nachricht|anfrage|bestellung))\b/u;

const saidToBeDone =
  /\b(?:(?:is|are|was|were|been|successfully|now) (?:\w+ )?(?:booked|confirmed|reserved|sent|received|submitted|accepted|registered)|(?:zostal\w*|jest) (?:\w+ )?(?:potwierdzon\w*|zarezerwowan\w*|wyslan\w*|przyjet\w*|zapisan\w*)|(?:wurde|ist|sind) (?:\w+ ){0,3}(?:bestatigt|reserviert|gebucht|gesendet|versendet|eingegangen))\b/u;

const ofThePerson =
  /\b(?:your|you (?:are|re|have been)|booking|reservation|order|message|request|appointment|registration|enquiry|inquiry|twoj\w*|twoja|panstwa|pani|pana|rezerwacja|wiadomosc|zgloszenie|wizyta|zamowienie|formularz|ihr|ihre|dein|deine|buchung|reservierung|nachricht|anfrage|bestellung)\b/u;

const saysDone = (line: string) => {
  const words = plainWordsOf(line);
  return (
    namedDone.test(words) ||
    (saidToBeDone.test(words) && ofThePerson.test(words))
  );
};

const takenOrNotFinished =
  /\b(?:already|(?:an)?other (?:time|date|day|table|slot|guest|person|customer|option|one)|(?:choose|select|pick) (?:a|an|the|your|another|different)|fully booked|sold out|taken|occupied|(?:reserved|held) (?:\w+ ){0,3}(?:until|for (?:the next )?\d+ (?:min\w*|hours?))|to continue|juz|inn\w+ (?:termin\w*|godzin\w*|dat\w*|dzien|stolik\w*|gosc\w*|osob\w*)|wybierz|zajet\w*|aby kontynuowac|bereits|schon (?:gebucht|reserviert|vergeben|belegt)|ander\w+ (?:termin\w*|zeit\w*|uhrzeit\w*|tag\w*|tisch\w*|gast\w*)|wahlen sie|ausgebucht|vergeben|belegt|um fortzufahren)\b/u;

const asksForMoney =
  /\b(?:(?:pay|payments?)(?! (?:is )?(?:at|on|upon|in) (?:the )?(?:restaurant|place|venue|location|arrival|site|spot|desk|reception|cash|person|hotel|salon|studio|office|property|door|counter|check))|checkout|(?:zaplac\w*|zaplat\w*|oplac\w*|platnosc\w*)(?! na miejscu)|(?:bezahl\w*|zahl\w*)(?! vor ort))\b/u;

const later =
  /\b(?:will (?:be |soon |then |shortly )?(?:confirm\w*|contact|call|email|write|reply|answer|get back|be in touch|respond|review)|(?:awaiting|waiting for|pending|subject to) (?:\w+ )?(?:confirmation|approval|review)|pending|(?:reservation|booking|table|appointment) request|request (?:is |was |has been )?(?:sent|received)|not yet confirmed|zostanie\w* (?:\w+ )?potwierdzon\w*|potwierdzimy|skontaktujemy|oddzwonimy|odpowiemy|oczekuj\w*|czeka na|prosb\w* o rezerwacj\w*|wird (?:\w+ ){0,3}(?:bestatigt|gepruft)|melden uns|bestatigen (?:wir|ihnen)|(?:reservierungs|buchungs)?anfrage)\b/u;

const needsTheOwner =
  /\b(?:complete (?:your|the) (?:booking|reservation|payment|order)|to (?:confirm|complete|finish|finalise|finalize|activate)|(?:please )?(?:confirm|verify) (?:your|the|it)|click (?:on )?(?:the|this) link|aby (?:potwierdzic|dokonczyc|zakonczyc)|kliknij|potwierdz|um (?:\w+ ){0,4}zu bestatigen|bestatigen sie|klicken sie)\b/u;

const failed =
  /\b(?:not|cannot|can t|couldn t|wasn t|isn t|unable|unfortunately|sorry|error|failed|failure|problem|wrong|invalid|incorrect|missing|required|try again|expired|no longer|declined|rejected|unavailable|nie|niestety|blad\w*|brak|niepoprawn\w*|nieprawidlow\w*|wymagan\w*|sprobuj|leider|nicht|kein\w*|fehler\w*|ungultig\w*|fehlt|erforderlich)\b/u;

const lateConfirmed = /\b(?:not yet|noch nicht|jeszcze nie)\b/u;

const notTheForm =
  /\b(?:codes?|pin|otp|sms|phone|telephone|mobile|cell|e ?mails?|mail|identity|verif\w*|accounts?|profile|device|log ?in|regist\w*|contact details|details|(?<!(?:confirmation|booking|reservation|order|message|request) )number|kod\w*|telefon\w*|tozsamosc\w*|weryfikacj\w*|zweryfikowan\w*|kont(?:o|a|em|u|cie)|profil\w*|urzadzeni\w*|zarejestr\w*|rejestr\w*|dane|numer(?! (?:rezerwacji|potwierdzenia|zgloszenia|zamowienia))|\w+code|handy\w*|mobil\w*|nummer|identitat|\w*konto|gerat|daten)\b/u;

const namesForm =
  /\b(?:booking|booked|reservation|reserved|order|message|request|appointment|visit|table|seats?|place|spot|enquiry|inquiry|rezerwacj\w*|zarezerwowan\w*|wiadomosc\w*|zgloszeni\w*|wizyt\w*|zamowieni\w*|formularz\w*|stolik\w*|buchung|gebucht|reservierung|reserviert|nachricht|anfrage|bestellung|termin|tisch)\b/u;

const wordsAboutForm = (line: string) => {
  const [words = ""] = plainWordsOf(line).split(notTheForm, 1);
  return namesForm.test(words) || namedDone.test(words) ? words : "";
};

const longestLine = 200;
const mostLines = 3;
const firstErrorStatus = 400;

const linesOf = ({ title, text }: Pick<BrowserLook, "title" | "text">) => [
  ...new Set(
    `${title}\n${text}`
      .split("\n")
      .map((line) => line.replaceAll(/\s+/gu, " ").trim())
      .filter((line) => line !== "")
  ),
];

const asksForMoneyIn = (text: string) =>
  asksForMoney.test(plainWordsOf(text)) || asksForDeposit(text);

const asksToPay = (after: BrowserLook, before: BrowserLook) => {
  const known = new Set(before.elements.map(({ name }) => name));
  return after.elements.some(
    ({ name, asksFor }) =>
      !known.has(name) && (asksFor === "payment" || asksForMoneyIn(name))
  );
};

const browserErrorCode = /^ERR_[A-Z_]+$/u;

const isErrorPageOfTheBrowser = (lines: readonly string[]) =>
  lines.some((line) => browserErrorCode.test(line));

const showable = (lines: readonly string[], mask: TextMask) =>
  lines
    .filter((line) => line.length <= longestLine && mask(line) === line)
    .slice(0, mostLines);

export interface SentFrom {
  readonly before: BrowserLook;
  readonly submit: SavedElement;
  readonly isConfirmedLater: boolean;
  readonly isOnlyText: boolean;
  readonly isAfterCode: boolean;
  readonly mask: TextMask;
}

const matching = (pattern: RegExp) => (line: string) =>
  pattern.test(plainWordsOf(line));

export const saysFailure = (after: BrowserLook, before: BrowserLook) => {
  const known = new Set(linesOf(before));
  return linesOf(after).some(
    (line) => !known.has(line) && matching(failed)(line)
  );
};

const isNotFinished = (
  fresh: readonly string[],
  after: BrowserLook,
  { before, submit }: Pick<SentFrom, "before" | "submit">
) =>
  ((after.status ?? 0) >= firstErrorStatus && after.status !== before.status) ||
  numberOfSaved(submit, after.elements) !== undefined ||
  fresh.some(matching(needsTheOwner)) ||
  fresh.some(matching(takenOrNotFinished)) ||
  fresh.some(asksForMoneyIn) ||
  asksToPay(after, before) ||
  fresh.some(
    (line) => matching(failed)(line) && !matching(lateConfirmed)(line)
  );

export const resultOnPage = (
  after: BrowserLook,
  { before, submit, isConfirmedLater, isOnlyText, isAfterCode, mask }: SentFrom
): PageResult => {
  const known = new Set([
    ...linesOf(before),
    ...after.elements.map(({ name }) => name.trim()),
  ]);
  const fresh = linesOf(after).filter((line) => !known.has(line));
  const unconfirmed: PageResult = {
    answer: "unconfirmed",
    lines: isErrorPageOfTheBrowser(fresh) ? [] : showable(fresh, mask),
  };
  if (codeFieldsOf(after).length > 0 && codeFieldsOf(before).length === 0) {
    return { answer: "asks_code", lines: [] };
  }
  if (isNotFinished(fresh, after, { before, submit })) {
    return unconfirmed;
  }
  const aboutForm = isAfterCode ? wordsAboutForm : (line: string) => line;
  const linesOfDone = fresh.filter((line) => saysDone(aboutForm(line)));
  const saysLater = fresh.filter(matching(later));
  if (
    linesOfDone.length === 0 &&
    !saysLater.some((line) => matching(later)(aboutForm(line)))
  ) {
    return unconfirmed;
  }
  const lines = showable(
    fresh.filter(
      (line) => saysLater.includes(line) || linesOfDone.includes(line)
    ),
    mask
  );
  if (!isOnlyText && (isConfirmedLater || saysLater.length > 0)) {
    return { answer: "requested", lines };
  }
  return linesOfDone.length > 0 ? { answer: "confirmed", lines } : unconfirmed;
};
