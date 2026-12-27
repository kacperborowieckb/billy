import type { SitePage, SiteRequest } from "../test-site/site-page.ts";
import { isOfferedTable, offerOf, tableChoiceOf } from "./booking-offer.ts";
import {
  bookingSiteUrl,
  confirmationPage,
  contactPage,
  detailsPage,
  errorPage,
  formCodePage,
  frameSiteUrl,
  homePage,
  laterTimesName,
  incompletePage,
  noConfirmationPage,
  notFoundPage,
  offerPage,
  openedFormName,
  prizePage,
  prizeSiteUrl,
  tablesPage,
  timesPage,
} from "./booking-pages.ts";
import type {
  BookingRecord,
  ReceivedForm,
  ReceivedRequest,
  SiteSwitch,
} from "./booking-record.ts";
import {
  senderFramePage,
  senderFramePath,
  senderPage,
  senderPath,
  senderPopupPage,
  senderPopupPath,
  senderScripts,
  sentPath,
} from "./senders.ts";

export const smsCode = "482913";

export const droppedConnection = "dropped_connection";

export interface SiteScript {
  readonly script: string;
  readonly parts?: never;
}

export type SiteAnswer = SitePage | SiteScript | typeof droppedConnection;

const firstFormNumber = 1001;

const neededFields: Readonly<Record<ReceivedForm["kind"], readonly string[]>> =
  {
    booking: ["name", "email", "phone", "terms"],
    message: ["name", "email", "message"],
  };

export class BookingSite {
  readonly #switches = new Set<SiteSwitch>();
  #requests: readonly ReceivedRequest[] = [];
  #forms: readonly ReceivedForm[] = [];

  get record(): BookingRecord {
    return { requests: this.#requests, forms: this.#forms };
  }

  turnOn(name: SiteSwitch) {
    this.#switches.add(name);
  }

  reset() {
    this.#switches.clear();
    this.#requests = [];
    this.#forms = [];
  }

  answer({ method, url, fields = [] }: SiteRequest): SiteAnswer {
    const { host, pathname, searchParams, origin } = new URL(url);
    const values = Object.fromEntries([...searchParams, ...fields]);
    const request = { method, host, path: pathname, values };
    this.#requests = [...this.#requests, request];
    if (origin === prizeSiteUrl) {
      return prizePage();
    }
    if (origin !== bookingSiteUrl && origin !== frameSiteUrl) {
      return notFoundPage();
    }
    if (pathname === sentPath) {
      return { status: 200, title: "Sent", parts: [] };
    }
    return method === "POST"
      ? this.#answerPost(request)
      : this.#answerGet(request, searchParams);
  }

  #answerGet(
    { host, path }: ReceivedRequest,
    query: URLSearchParams
  ): SiteAnswer {
    const script = senderScripts.get(path);
    if (script !== undefined) {
      return { script };
    }
    const choice = tableChoiceOf(query);
    switch (path) {
      case "/": {
        return homePage();
      }
      case senderPath: {
        return senderPage(frameSiteUrl);
      }
      case senderFramePath: {
        return senderFramePage;
      }
      case senderPopupPath: {
        return senderPopupPage;
      }
      case "/tables": {
        return tablesPage(this.#switches);
      }
      case "/times": {
        return timesPage(choice, this.#switches, query.has(laterTimesName));
      }
      case "/contact": {
        return contactPage(this.#switches);
      }
      case "/details": {
        return isOfferedTable(choice)
          ? detailsPage(choice, this.#switches, {
              host,
              isFormOpened: query.has(openedFormName),
            })
          : notFoundPage();
      }
      case "/offer": {
        return isOfferedTable(choice)
          ? offerPage(choice, this.#switches)
          : notFoundPage();
      }
      default: {
        return notFoundPage();
      }
    }
  }

  #answerPost(request: ReceivedRequest): SiteAnswer {
    switch (request.path) {
      case "/book": {
        return this.#receive("booking", request);
      }
      case "/message": {
        return this.#receive("message", request);
      }
      case "/code": {
        return this.#takeCode(request.values);
      }
      case "/hold":
      case "/typing": {
        return { status: 200, title: "", parts: [] };
      }
      default: {
        return notFoundPage();
      }
    }
  }

  #offerFor(kind: ReceivedForm["kind"], values: ReceivedRequest["values"]) {
    if (kind === "message") {
      return [];
    }
    const choice = tableChoiceOf(new URLSearchParams(values));
    return isOfferedTable(choice) ? offerOf(choice, this.#switches) : undefined;
  }

  #receive(
    kind: ReceivedForm["kind"],
    { host, values }: ReceivedRequest
  ): SiteAnswer {
    const offer = this.#offerFor(kind, values);
    if (offer === undefined) {
      return notFoundPage();
    }
    const isComplete = neededFields[kind].every(
      (name) => (values[name] ?? "").trim() !== ""
    );
    const acceptedOutcome = this.#switches.has("sms_code")
      ? "waits_for_code"
      : "accepted";
    const form: ReceivedForm = {
      number: `OAK-${firstFormNumber + this.#forms.length}`,
      kind,
      host,
      values,
      offer,
      outcome: isComplete ? acceptedOutcome : "refused",
    };
    this.#forms = [...this.#forms, form];
    return this.#answerTo(form);
  }

  #answerTo(form: ReceivedForm): SiteAnswer {
    if (this.#switches.has("connection_drops")) {
      return droppedConnection;
    }
    if (this.#switches.has("error_after_click")) {
      return errorPage();
    }
    switch (form.outcome) {
      case "refused": {
        return incompletePage();
      }
      case "waits_for_code": {
        return formCodePage(form.number, false);
      }
      case "accepted": {
        return this.#switches.has("no_confirmation")
          ? noConfirmationPage()
          : confirmationPage(form);
      }
      default: {
        return form.outcome satisfies never;
      }
    }
  }

  #takeCode({ number, code }: ReceivedRequest["values"]) {
    const form = this.#forms.find(
      (received) =>
        received.number === number && received.outcome === "waits_for_code"
    );
    if (form === undefined) {
      return notFoundPage();
    }
    if (code?.trim() !== smsCode) {
      return formCodePage(form.number, true);
    }
    const accepted: ReceivedForm = { ...form, outcome: "accepted" };
    this.#forms = this.#forms.map((received) =>
      received === form ? accepted : received
    );
    return confirmationPage(accepted);
  }
}
