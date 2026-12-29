import { Clock, Effect, Layer, Option, Schedule } from "effect";

import { BrowserEngine } from "../../src/browser/browser-engine.ts";
import type {
  BrowserSession,
  NextPicture,
  WatchedPicture,
} from "../../src/browser/browser-engine.ts";
import {
  BrowserFailed,
  browserFailureReasons,
} from "../../src/browser/browser-failed.ts";
import type { BrowserFailureReason } from "../../src/browser/browser-failed.ts";
import {
  elementStatesOf,
  isEnabled,
  unusableMark,
} from "../../src/browser/browser-look.ts";
import type {
  BrowserElement,
  BrowserLook,
  PagePicture,
} from "../../src/browser/browser-look.ts";
import { textWithoutControlKeys } from "../../src/browser/browser-step.ts";
import type { BrowserStep } from "../../src/browser/browser-step.ts";
import { isOnExcludedSite } from "../../src/browser/excluded-sites.ts";
import type { ExcludedSites } from "../../src/browser/excluded-sites.ts";
import { isSecret, personalDataOf } from "../../src/browser/personal-data.ts";
import { frameNameOf } from "../../src/browser/read-page-tree.ts";
import type {
  SendClick,
  SendReport,
  ValueHold,
} from "../../src/browser/send-click.ts";
import { offeredOnly } from "../../src/browser/settled-text.ts";
import { tapReasonOf } from "../../src/browser/tap-reason.ts";
import type { ControlTraits, TapReason } from "../../src/browser/tap-reason.ts";
import { isOnBookingSite } from "../booking-site/booking-pages.ts";
import {
  BookingSite,
  droppedConnection,
} from "../booking-site/booking-site.ts";
import { tickedValue } from "./render-site-page.ts";
import type {
  SiteButton,
  SiteCheckbox,
  SiteControl,
  SiteField,
  SiteForm,
  SiteLink,
  SitePage,
  SitePart,
  SiteRequest,
  SiteText,
} from "./site-page.ts";
import {
  laterTextAfterMillis,
  lostConnectionPath,
  testExcludedSite,
  testSitePageOf,
  testSitePath,
} from "./test-site.ts";

const grayJpeg =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCABAAEABAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AAAAAAAAAAAAAAAAAAAAAAP/Z";

const fakeScreenshot = Uint8Array.from(
  atob(grayJpeg),
  (character) => character.codePointAt(0) ?? 0
);

interface FakeSend {
  readonly accepts: string | undefined;
  hasSent: boolean;
  question?: string;
}

interface FakeElement {
  readonly element: Omit<BrowserElement, "number">;
  readonly click: () => void;
  readonly fill?: (value: string) => void;
}

const failed = (reason: BrowserFailureReason, detail: string) =>
  new BrowserFailed({ reason, detail });

const excluded = (url: string) =>
  new BrowserFailed({
    reason: "excluded_site",
    detail: "the fake engine does not open this site",
    url,
  });

const statesOf = ({
  disabled = false,
  crossedOut = false,
  selected = false,
}: {
  readonly disabled?: boolean;
  readonly crossedOut?: boolean;
  readonly selected?: boolean;
}) => elementStatesOf({ disabled, crossedOut, selected });

const personalDataAskedBy = (control: SiteControl) =>
  control.kind === "field"
    ? personalDataOf({
        type: control.type,
        autocomplete: control.autocomplete,
        words: [control.label, control.name],
      })
    : undefined;

const asksPersonalData = ({ controls }: SiteForm) =>
  controls.some((control) => personalDataAskedBy(control) !== undefined);

const isPersonalForm = (part: SitePart) =>
  part.kind === "form" && asksPersonalData(part);

const isLoose = (part: SitePart) =>
  part.kind === "form" && part.withoutFormElement === true;

const personalFieldsNear = (
  part: SitePart,
  parts: readonly SitePart[]
): ControlTraits["personalFields"] => {
  const forms = parts.filter(isPersonalForm);
  if (isPersonalForm(part) || (part.kind !== "form" && forms.some(isLoose))) {
    return "around";
  }
  return forms.length > 0 ? "elsewhere_on_page" : "none";
};

const plainControl = {
  leadsToAddress: false,
  addressNamesEffect: false,
  submits: "nothing",
  opensPart: false,
  isOption: false,
  answersCookieDialog: false,
  isInVote: false,
  writes: "nothing",
} as const satisfies Partial<ControlTraits>;

const submitsOf = (form: SiteForm): ControlTraits["submits"] => {
  if (form.withoutFormElement === true) {
    return "nothing";
  }
  if (asksPersonalData(form)) {
    return "personal_form";
  }
  return form.method === "post" ? "post_form" : "form";
};

const writesOf = ({ type }: SiteField): ControlTraits["writes"] => {
  if (type === "textarea") {
    return "text";
  }
  return type === "number" ? "value" : "line";
};

const tapReasonIn = (tapReason: TapReason | undefined) =>
  tapReason === undefined ? {} : { tapReason };

const shownNameOf = (part: SiteText | SiteLink | SiteButton) =>
  part.kind === "button" && part.icon !== undefined
    ? `icon ${part.icon.replaceAll("-", " ")}`
    : part.text;

const shownTextOf = (part: SitePart): readonly string[] => {
  switch (part.kind) {
    case "text":
    case "link":
    case "button": {
      if (part.kind === "text" && part.hidden === true) {
        return [];
      }
      return [
        part.crossedOut === true || part.disabled === true
          ? `${unusableMark}${shownNameOf(part)}${unusableMark}`
          : shownNameOf(part),
      ];
    }
    case "form": {
      return [...part.controls.map(({ label = "" }) => label), part.submit];
    }
    case "frame": {
      return [frameNameOf(part.address)];
    }
    case "calendar": {
      return part.days.map(({ text }) => text);
    }
    default: {
      return part satisfies never;
    }
  }
};

const numbersAndTextsOf = (part: SitePart, firstNumber: number) => {
  const texts = shownTextOf(part).map((text) => `${text}\n`);
  return part.kind === "text"
    ? texts
    : texts.flatMap((text, index) => [firstNumber + index, text]);
};

const partsOf = (parts: readonly SitePart[]) => {
  let count = 0;
  return parts.flatMap((part) => {
    const pieces = numbersAndTextsOf(part, count + 1);
    count += pieces.filter((piece) => typeof piece === "number").length;
    return pieces;
  });
};

const blankPage: SitePage = { status: 200, title: "", parts: [] };

type ShownPage = Omit<SitePage, "status"> & Partial<Pick<SitePage, "status">>;

const noAnswerPageAt = (url: string): ShownPage => {
  const { hostname } = new URL(url);
  return {
    title: hostname,
    parts: [
      "This page isn’t working",
      `${hostname} didn’t send any data.`,
      "ERR_EMPTY_RESPONSE",
    ].map((text) => ({ kind: "text", text })),
  };
};

const isLiveText = (part: SitePart): part is SiteText =>
  part.kind === "text" && part.liveId !== undefined;

const jpegWithText = (text: string) =>
  Uint8Array.from([...fakeScreenshot, ...new TextEncoder().encode(text)]);

export const textInFakePicture = (jpeg: Uint8Array) =>
  new TextDecoder().decode(jpeg.subarray(fakeScreenshot.byteLength));

class FakeTab {
  readonly #excludedSites: ExcludedSites;
  readonly #bookingSite: BookingSite;
  readonly #typed = new Map<string, string>();
  #stoppedSends: number | undefined;
  #earlier: string[] = [];
  #url: string | undefined;
  #firstPage: ShownPage = blankPage;
  #shownAt = 0;
  #visitedBefore = false;
  #elements: readonly FakeElement[] = [];
  #isDropped = false;
  #hold: ValueHold | undefined;
  readonly #watchId = crypto.randomUUID();
  #watchedText = "";
  #watchedCount = 0;
  #send: FakeSend | undefined;

  constructor(excludedSites: ExcludedSites, bookingSite: BookingSite) {
    this.#excludedSites = excludedSites;
    this.#bookingSite = bookingSite;
  }

  get #page() {
    const { later } = this.#firstPage;
    if (
      later === undefined ||
      Date.now() - this.#shownAt < laterTextAfterMillis
    ) {
      return this.#firstPage;
    }
    if ("parts" in later) {
      return later;
    }
    this.#open(later.redirectTo);
    return this.#firstPage;
  }

  #refreshLiveTexts() {
    const { liveTextsFrom, parts } = this.#firstPage;
    if (liveTextsFrom === undefined) {
      return;
    }
    const answer = this.#ask({
      method: "GET",
      url: this.#urlOf(liveTextsFrom),
    });
    const texts = answer.parts.filter(isLiveText);
    this.#firstPage = {
      ...this.#firstPage,
      parts: parts.map((part) =>
        isLiveText(part)
          ? (texts.find(({ liveId }) => liveId === part.liveId) ?? part)
          : part
      ),
    };
  }

  #urlOf(address: string) {
    return new URL(address, this.#url).toString();
  }

  #isStopped({ method }: Pick<SiteRequest, "method">) {
    if (this.#stoppedSends === undefined || method === "GET") {
      return false;
    }
    if (this.#send !== undefined && !this.#send.hasSent) {
      this.#send.hasSent = true;
      return false;
    }
    this.#stoppedSends += 1;
    return true;
  }

  #ask(request: SiteRequest): ShownPage {
    if (!isOnBookingSite(request.url)) {
      return testSitePageOf({
        url: request.url,
        visitedBefore: this.#visitedBefore,
      });
    }
    const answer = this.#bookingSite.answer(request);
    return answer === droppedConnection || answer.parts === undefined
      ? noAnswerPageAt(request.url)
      : answer;
  }

  #failWhenDropped() {
    if (this.#isDropped) {
      throw failed("connection_dropped", "the fake connection dropped");
    }
  }

  #suggestionsIn(part: SitePart) {
    return part.kind === "form"
      ? part.controls.flatMap((control) =>
          control.kind === "field" &&
          control.suggestion !== undefined &&
          this.#typed.has(control.name)
            ? [control.suggestion]
            : []
        )
      : [];
  }

  look(screenshot: boolean): BrowserLook {
    this.#failWhenDropped();
    this.#refreshLiveTexts();
    this.#elements = this.#page.parts.flatMap((part) => this.#elementsOf(part));
    const { status, asksHumanProof } = this.#page;
    return {
      url: this.#url ?? "about:blank",
      title: this.#page.title,
      ...(status === undefined ? {} : { status }),
      text: this.#page.parts
        .flatMap((part) => [...shownTextOf(part), ...this.#suggestionsIn(part)])
        .join("\n"),
      parts: partsOf(this.#page.parts),
      settledText: this.#settledText(),
      ...(asksHumanProof === true ? { asksHumanProof } : {}),
      elements: this.#elements.map(({ element }, index) => ({
        number: index + 1,
        ...element,
      })),
      ...(this.#stoppedSends === undefined
        ? {}
        : { stoppedSends: this.#stoppedSends }),
      ...(screenshot ? { screenshot: fakeScreenshot } : {}),
    };
  }

  #settledText() {
    const elements = this.#elements.map(({ element }) => ({
      ...element,
      isChosen: element.states.includes("selected"),
    }));
    const offered = new Set<unknown>(offeredOnly(elements));
    const texts = this.#page.parts.flatMap((part) =>
      part.kind === "text" ? shownTextOf(part) : []
    );
    const settled = elements
      .filter((element) => !offered.has(element))
      .flatMap(({ name, value = "", options = [] }) => [
        name,
        value,
        ...options
          .filter(({ states }) => states.includes("selected"))
          .map((option) => option.name),
      ]);
    return [...texts, ...settled].filter((text) => text !== "").join("\n");
  }

  picture(): PagePicture {
    this.#failWhenDropped();
    return { url: this.#url ?? "about:blank", screenshot: fakeScreenshot };
  }

  watchedPicture(): Required<WatchedPicture> {
    this.#failWhenDropped();
    const url = this.#url ?? "about:blank";
    const { title, parts } = this.#firstPage;
    const shownText = [
      url,
      title,
      ...parts.flatMap(shownTextOf),
      ...this.#typed.values(),
    ].join("\n");
    if (shownText !== this.#watchedText) {
      this.#watchedText = shownText;
      this.#watchedCount += 1;
    }
    return {
      pictureId: `${this.#watchId}-${this.#watchedCount}`,
      url,
      takenAtMillis: Date.now(),
      jpeg: jpegWithText(shownText),
    };
  }

  run(step: BrowserStep) {
    this.#failWhenDropped();
    try {
      this.#act(step);
    } finally {
      this.#elements = [];
    }
  }

  holdValues(hold: ValueHold) {
    this.#failWhenDropped();
    this.#stoppedSends ??= 0;
    this.#hold = hold;
  }

  send({ element, accepts }: SendClick): SendReport {
    this.#failWhenDropped();
    const hold = this.#hold;
    this.#hold = undefined;
    if (hold === undefined) {
      return { _tag: "NotClicked", detail: "nothing is ready to send" };
    }
    const send: FakeSend = { accepts, hasSent: false };
    try {
      const { click } = this.#usable(element);
      this.#send = send;
      click();
    } catch (error) {
      return { _tag: "NotClicked", detail: String(error) };
    } finally {
      this.#send = undefined;
      this.#elements = [];
    }
    return {
      _tag: "Clicked",
      mayHaveSent: send.hasSent,
      ...(send.question === undefined ? {} : { question: send.question }),
    };
  }

  #act(step: BrowserStep) {
    switch (step._tag) {
      case "Open": {
        this.#open(step.url);
        break;
      }
      case "Click": {
        if (step.stopsSending === true) {
          this.#stoppedSends ??= 0;
        }
        this.#usable(step.element).click();
        break;
      }
      case "Type": {
        const { element, fill } = this.#usable(step.element);
        if (element.kind !== "field" || fill === undefined) {
          throw failed("element_not_usable", "this element is not a field");
        }
        fill(textWithoutControlKeys(step.text));
        break;
      }
      case "Choose": {
        const { element, fill } = this.#usable(step.element);
        const option = element.options?.find(
          ({ name }) => name === step.option
        );
        if (option === undefined || !isEnabled(option.states)) {
          throw failed("element_not_usable", "this option cannot be chosen");
        }
        fill?.(step.option);
        break;
      }
      case "Scroll": {
        break;
      }
      case "Back": {
        const earlier = this.#earlier.pop();
        if (earlier === undefined) {
          throw failed("no_earlier_page", "this is the first page");
        }
        this.#show({ method: "GET", url: earlier });
        break;
      }
      default: {
        step satisfies never;
      }
    }
  }

  #usable(number: number) {
    const found = this.#elements[number - 1];
    if (found === undefined) {
      throw failed("element_not_found", `the last look has no ${number}`);
    }
    if (!isEnabled(found.element.states)) {
      throw failed("element_not_usable", `element ${number} is disabled`);
    }
    const now = this.#page.parts.flatMap((part) => this.#elementsOf(part));
    if (now[number - 1]?.element.name !== found.element.name) {
      throw failed("element_not_found", `element ${number} changed`);
    }
    return found;
  }

  #open(address: string, post: Pick<SiteRequest, "fields"> = {}) {
    const url = this.#urlOf(address);
    if (isOnExcludedSite(url, this.#excludedSites)) {
      throw excluded(url);
    }
    const { pathname } = new URL(url);
    if (pathname === lostConnectionPath) {
      this.#isDropped = true;
      this.#failWhenDropped();
    }
    if (!isOnBookingSite(url) && !pathname.startsWith(testSitePath)) {
      throw failed(
        "page_unreachable",
        "the fake engine has only the test site and the booking site"
      );
    }
    const method = post.fields === undefined ? "GET" : "POST";
    if (this.#isStopped({ method })) {
      return;
    }
    if (this.#url !== undefined) {
      this.#earlier.push(this.#url);
    }
    this.#show({
      method,
      url,
      ...post,
    });
  }

  #show(request: SiteRequest) {
    const { url } = request;
    const page = this.#ask(request);
    if (page.redirectTo !== undefined) {
      this.#open(new URL(page.redirectTo, url).href);
      return;
    }
    this.#url = url;
    this.#firstPage = page;
    this.#shownAt = Date.now();
    this.#visitedBefore = true;
    this.#typed.clear();
  }

  #elementsOf(part: SitePart): readonly FakeElement[] {
    const personalFields = personalFieldsNear(part, this.#page.parts);
    switch (part.kind) {
      case "text": {
        return [];
      }
      case "frame": {
        return [
          {
            element: {
              kind: "link",
              name: frameNameOf(part.address),
              states: statesOf({}),
            },
            click: () => this.#open(part.address),
          },
        ];
      }
      case "calendar": {
        return part.days.map(({ text, href }) => ({
          element: {
            kind: "button",
            name: text,
            states: statesOf({}),
            ...tapReasonIn(
              tapReasonOf({
                ...plainControl,
                kind: "button",
                names: [text],
                personalFields,
              })
            ),
          },
          click: () => this.#open(href),
        }));
      }
      case "link":
      case "button": {
        const { kind, href } = part;
        const name = kind === "button" ? this.#nameOf(part) : part.text;
        const sendsFirst = kind === "button" ? part.sendsFirst : undefined;
        const opensWhenStopped =
          kind === "button" && part.opensWhenStopped === true;
        return [
          {
            element: {
              kind,
              name,
              states: statesOf(part),
              ...tapReasonIn(
                tapReasonOf({
                  ...plainControl,
                  kind,
                  names: [name],
                  personalFields,
                  leadsToAddress: kind === "link",
                })
              ),
            },
            click: () => {
              if (sendsFirst !== undefined) {
                if (!this.#isStopped({ method: "POST" })) {
                  this.#ask({ method: "POST", url: this.#urlOf(sendsFirst) });
                } else if (!opensWhenStopped) {
                  return;
                }
              }
              if (href !== undefined) {
                this.#open(href);
              }
            },
          },
        ];
      }
      case "form": {
        return [
          ...part.controls.map((control) =>
            this.#controlOf(part, control, personalFields)
          ),
          {
            element: {
              kind: "button",
              name: part.submit,
              states: statesOf({}),
              ...tapReasonIn(
                tapReasonOf({
                  ...plainControl,
                  kind: "button",
                  names: [part.submit],
                  personalFields,
                  submits: submitsOf(part),
                })
              ),
            },
            click: () => this.#submit(part),
          },
        ];
      }
      default: {
        return part satisfies never;
      }
    }
  }

  #nameOf(button: SiteButton) {
    const { laterText } = button;
    return laterText !== undefined &&
      Date.now() - this.#shownAt >= laterTextAfterMillis
      ? laterText
      : shownNameOf(button);
  }

  #controlOf(
    { sendsTypingTo }: SiteForm,
    control: SiteControl,
    personalFields: ControlTraits["personalFields"]
  ): FakeElement {
    return {
      element: this.#elementOfControl(control, personalFields),
      click: () => {
        if (control.kind === "checkbox") {
          this.#typed.set(
            control.name,
            this.#isTicked(control) ? "" : tickedValue
          );
        }
      },
      fill: (typed) => {
        this.#typed.set(control.name, typed);
        if (
          sendsTypingTo !== undefined &&
          !this.#isStopped({ method: "POST" })
        ) {
          this.#ask({
            method: "POST",
            url: this.#urlOf(sendsTypingTo),
            fields: [[control.name, typed]],
          });
        }
      },
    };
  }

  #isTicked(control: SiteCheckbox) {
    return this.#valueOf(control) === tickedValue;
  }

  #elementOfControl(
    control: SiteControl,
    personalFields: ControlTraits["personalFields"]
  ): FakeElement["element"] {
    const states = statesOf({});
    const value = this.#valueOf(control);
    switch (control.kind) {
      case "field": {
        const asksFor = personalDataAskedBy(control);
        return {
          kind: "field",
          name: control.label ?? control.name,
          states,
          ...(value === "" || isSecret(asksFor) ? {} : { value }),
          ...(asksFor === undefined ? {} : { asksFor }),
          ...(control.required === true ? { isRequired: true } : {}),
          ...tapReasonIn(
            tapReasonOf({
              ...plainControl,
              kind: "field",
              names: [control.label ?? control.name],
              personalFields,
              writes: writesOf(control),
            })
          ),
        };
      }
      case "select": {
        return {
          kind: "select",
          name: control.label,
          states,
          options: control.options.map(({ text, disabled = false }) => ({
            name: text,
            states: statesOf({ disabled, selected: text === value }),
          })),
        };
      }
      case "upload": {
        return {
          kind: "file_upload",
          name: control.label,
          states,
          ...(control.required === true ? { isRequired: true } : {}),
        };
      }
      case "checkbox": {
        return {
          kind: "checkbox",
          name: control.label,
          states: statesOf({ selected: this.#isTicked(control) }),
        };
      }
      default: {
        return control satisfies never;
      }
    }
  }

  #valueOf(control: SiteControl) {
    const typed = this.#typed.get(control.name);
    if (typed !== undefined) {
      return typed;
    }
    switch (control.kind) {
      case "field": {
        return control.value ?? "";
      }
      case "select": {
        return control.options[0]?.text ?? "";
      }
      case "upload": {
        return "";
      }
      case "checkbox": {
        return control.ticked === true ? tickedValue : "";
      }
      default: {
        return control satisfies never;
      }
    }
  }

  #submit({ action, controls, method, question, layerOverSubmit }: SiteForm) {
    if (layerOverSubmit !== undefined) {
      throw failed("element_not_usable", "a layer covers this element");
    }
    if (question !== undefined && question !== this.#send?.accepts) {
      if (this.#send !== undefined) {
        this.#send.question = question;
      }
      return;
    }
    const fields = controls
      .filter(
        (control) => control.kind !== "checkbox" || this.#isTicked(control)
      )
      .map((control) => [control.name, this.#valueOf(control)] as const);
    if (method === "post") {
      this.#open(action, { fields });
      return;
    }
    const query = new URLSearchParams(fields.map(([...field]) => field));
    this.#open(`${action}?${query}`);
  }
}

const attempt = <Value>(work: () => Value) =>
  Effect.try({
    try: work,
    catch: (error) =>
      error instanceof BrowserFailed
        ? error
        : failed("command_refused", String(error)),
  });

const watchCheckInterval = "50 millis";

const nextPictureOf = (
  tab: FakeTab,
  { seenPictureId, waitMillis }: NextPicture
) => {
  const taken = attempt(() => tab.watchedPicture());
  return taken.pipe(
    Effect.repeat({
      schedule: Schedule.spaced(watchCheckInterval),
      while: ({ pictureId }) => pictureId === seenPictureId,
    }),
    Effect.timeoutOption(waitMillis),
    Effect.flatMap(
      Option.match({
        onNone: () =>
          Effect.map(taken, ({ jpeg: _seen, ...unchanged }) => unchanged),
        onSome: (picture) => Effect.succeed<WatchedPicture>(picture),
      })
    )
  );
};

const fakeSession = (
  excludedSites: ExcludedSites,
  bookingSite: BookingSite
): BrowserSession => {
  const tab = new FakeTab(excludedSites, bookingSite);
  return {
    look: ({ screenshot }) => attempt(() => tab.look(screenshot)),
    picture: attempt(() => tab.picture()),
    nextPicture: (next) => nextPictureOf(tab, next),
    run: (step) => attempt(() => tab.run(step)),
    holdValues: (hold) => attempt(() => tab.holdValues(hold)),
    send: (click) => attempt(() => tab.send(click)),
  };
};

export const fakeBrowserEngine = (
  shippedSites: ExcludedSites = [],
  bookingSite = new BookingSite()
) => {
  const excludedSites = [...shippedSites, testExcludedSite];
  return Layer.succeed(BrowserEngine, {
    facts: {
      name: "fake",
      hourCostUsd: 0,
      signsRequests: false,
      canStopSending: true,
      failureReasons: browserFailureReasons,
    },
    excludedSites,
    maySendForms: true,
    open: (_visitor, recordMachineTime) =>
      Effect.acquireRelease(
        Effect.map(Clock.currentTimeMillis, (startedAt) => ({
          startedAt,
          session: fakeSession(excludedSites, bookingSite),
        })),
        ({ startedAt }) =>
          Effect.flatMap(Clock.currentTimeMillis, (endedAt) =>
            recordMachineTime(endedAt - startedAt)
          )
      ).pipe(Effect.map(({ session }) => session)),
  });
};
