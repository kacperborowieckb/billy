import { Clock, Effect, Layer } from "effect";

import { BrowserEngine } from "../../src/browser/browser-engine.ts";
import type { BrowserSession } from "../../src/browser/browser-engine.ts";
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
import { personalDataOf } from "../../src/browser/personal-data.ts";
import type {
  SiteButton,
  SiteControl,
  SiteForm,
  SitePage,
  SitePart,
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
          ? `${unusableMark}${part.text}${unusableMark}`
          : part.text,
      ];
    }
    case "form": {
      return [...part.controls.map(({ label = "" }) => label), part.submit];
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

class FakeTab {
  readonly #excludedSites: ExcludedSites;
  readonly #typed = new Map<string, string>();
  #earlier: string[] = [];
  #url: string | undefined;
  #firstPage = blankPage;
  #shownAt = 0;
  #visitedBefore = false;
  #elements: readonly FakeElement[] = [];
  #isDropped = false;

  constructor(excludedSites: ExcludedSites) {
    this.#excludedSites = excludedSites;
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
    this.#elements = this.#page.parts.flatMap((part) => this.#elementsOf(part));
    return {
      url: this.#url ?? "about:blank",
      title: this.#page.title,
      status: this.#page.status,
      text: this.#page.parts
        .flatMap((part) => [...shownTextOf(part), ...this.#suggestionsIn(part)])
        .join("\n"),
      parts: partsOf(this.#page.parts),
      elements: this.#elements.map(({ element }, index) => ({
        number: index + 1,
        ...element,
      })),
      ...(screenshot ? { screenshot: fakeScreenshot } : {}),
    };
  }

  picture(): PagePicture {
    this.#failWhenDropped();
    return { url: this.#url ?? "about:blank", screenshot: fakeScreenshot };
  }

  run(step: BrowserStep) {
    this.#failWhenDropped();
    try {
      this.#act(step);
    } finally {
      this.#elements = [];
    }
  }

  #act(step: BrowserStep) {
    switch (step._tag) {
      case "Open": {
        this.#open(step.url);
        break;
      }
      case "Click": {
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
        this.#show(earlier);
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

  #open(address: string) {
    const url = new URL(address, this.#url).toString();
    if (isOnExcludedSite(url, this.#excludedSites)) {
      throw excluded(url);
    }
    const { pathname } = new URL(url);
    if (pathname === lostConnectionPath) {
      this.#isDropped = true;
      this.#failWhenDropped();
    }
    if (!pathname.startsWith(testSitePath)) {
      throw failed(
        "page_unreachable",
        "the fake engine has only the test site"
      );
    }
    if (this.#url !== undefined) {
      this.#earlier.push(this.#url);
    }
    this.#show(url);
  }

  #show(url: string) {
    const page = testSitePageOf({ url, visitedBefore: this.#visitedBefore });
    if (page.redirectTo !== undefined) {
      this.#open(page.redirectTo);
      return;
    }
    this.#url = url;
    this.#firstPage = page;
    this.#shownAt = Date.now();
    this.#visitedBefore = true;
    this.#typed.clear();
  }

  #elementsOf(part: SitePart): readonly FakeElement[] {
    switch (part.kind) {
      case "text": {
        return [];
      }
      case "link":
      case "button": {
        const { kind, href } = part;
        return [
          {
            element: {
              kind,
              name: kind === "button" ? this.#nameOf(part) : part.text,
              states: statesOf(part),
            },
            click: () => {
              if (href !== undefined) {
                this.#open(href);
              }
            },
          },
        ];
      }
      case "form": {
        const formAsksFor = part.controls
          .map(personalDataAskedBy)
          .find((kind) => kind !== undefined);
        const inForm = formAsksFor === undefined ? {} : { formAsksFor };
        return [
          ...part.controls.map((control) => this.#controlOf(control, inForm)),
          {
            element: {
              kind: "button",
              name: part.submit,
              states: statesOf({}),
              ...inForm,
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

  #nameOf({ text, laterText }: SiteButton) {
    return laterText !== undefined &&
      Date.now() - this.#shownAt >= laterTextAfterMillis
      ? laterText
      : text;
  }

  #controlOf(
    control: SiteControl,
    inForm: Pick<BrowserElement, "formAsksFor">
  ): FakeElement {
    return {
      element: this.#elementOfControl(control, inForm),
      click: () => null,
      fill: (typed) => this.#typed.set(control.name, typed),
    };
  }

  #elementOfControl(
    control: SiteControl,
    inForm: Pick<BrowserElement, "formAsksFor">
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
          ...(value === "" || asksFor === "password" ? {} : { value }),
          ...(asksFor === undefined ? {} : { asksFor }),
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
        return { kind: "file_upload", name: control.label, states, ...inForm };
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
      default: {
        return control satisfies never;
      }
    }
  }

  #submit({ action, controls }: SiteForm) {
    const query = new URLSearchParams(
      controls.map((control) => [control.name, this.#valueOf(control)])
    );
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

const fakeSession = (excludedSites: ExcludedSites): BrowserSession => {
  const tab = new FakeTab(excludedSites);
  return {
    look: ({ screenshot }) => attempt(() => tab.look(screenshot)),
    picture: attempt(() => tab.picture()),
    run: (step) => attempt(() => tab.run(step)),
  };
};

export const fakeBrowserEngine = (shippedSites: ExcludedSites = []) => {
  const excludedSites = [...shippedSites, testExcludedSite];
  return Layer.succeed(BrowserEngine, {
    facts: {
      name: "fake",
      hourCostUsd: 0,
      signsRequests: false,
      failureReasons: browserFailureReasons,
    },
    excludedSites,
    open: (_visitor, recordMachineTime) =>
      Effect.acquireRelease(
        Effect.map(Clock.currentTimeMillis, (startedAt) => ({
          startedAt,
          session: fakeSession(excludedSites),
        })),
        ({ startedAt }) =>
          Effect.flatMap(Clock.currentTimeMillis, (endedAt) =>
            recordMachineTime(endedAt - startedAt)
          )
      ).pipe(Effect.map(({ session }) => session)),
  });
};
