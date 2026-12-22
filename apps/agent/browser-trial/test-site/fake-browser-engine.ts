import { Effect, Layer } from "effect";

import { BrowserEngine } from "../../src/browser/browser-engine.ts";
import type { BrowserSession } from "../../src/browser/browser-engine.ts";
import {
  BrowserFailed,
  browserFailureReasons,
} from "../../src/browser/browser-failed.ts";
import type { BrowserFailureReason } from "../../src/browser/browser-failed.ts";
import {
  crossedOutMark,
  elementStatesOf,
} from "../../src/browser/browser-look.ts";
import type {
  BrowserElement,
  BrowserLook,
} from "../../src/browser/browser-look.ts";
import type { BrowserStep } from "../../src/browser/browser-step.ts";
import type {
  SiteField,
  SiteForm,
  SitePage,
  SitePart,
  SiteSelect,
} from "./site-page.ts";
import { testSitePageOf, testSitePath } from "./test-site.ts";

const fakeScreenshot = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);

interface FakeElement {
  readonly element: Omit<BrowserElement, "number">;
  readonly click: () => void;
  readonly fill?: (value: string) => void;
}

const failed = (reason: BrowserFailureReason, detail: string) =>
  new BrowserFailed({ reason, detail });

const statesOf = ({
  disabled = false,
  crossedOut = false,
  selected = false,
}: {
  readonly disabled?: boolean;
  readonly crossedOut?: boolean;
  readonly selected?: boolean;
}) => elementStatesOf({ disabled, crossedOut, selected });

const shownTextOf = (part: SitePart): readonly string[] => {
  switch (part.kind) {
    case "text":
    case "link":
    case "button": {
      if (part.kind === "text" && part.hidden === true) {
        return [];
      }
      return [
        part.crossedOut === true
          ? `${crossedOutMark}${part.text}${crossedOutMark}`
          : part.text,
      ];
    }
    case "form": {
      return [...part.controls.map(({ label }) => label), part.submit];
    }
    default: {
      return part satisfies never;
    }
  }
};

const blankPage: SitePage = { status: 200, title: "", parts: [] };

class FakeTab {
  readonly #typed = new Map<string, string>();
  #earlier: string[] = [];
  #url: string | undefined;
  #page = blankPage;
  #visitedBefore = false;
  #elements: readonly FakeElement[] = [];

  look(screenshot: boolean): BrowserLook {
    this.#elements = this.#page.parts.flatMap((part) => this.#elementsOf(part));
    return {
      url: this.#url ?? "about:blank",
      title: this.#page.title,
      status: this.#page.status,
      text: this.#page.parts.flatMap(shownTextOf).join("\n"),
      elements: this.#elements.map(({ element }, index) => ({
        number: index + 1,
        ...element,
      })),
      ...(screenshot ? { screenshot: fakeScreenshot } : {}),
    };
  }

  run(step: BrowserStep) {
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
        fill(step.text);
        break;
      }
      case "Choose": {
        const { element, fill } = this.#usable(step.element);
        const option = element.options?.find(
          ({ name }) => name === step.option
        );
        if (option === undefined || option.states.includes("disabled")) {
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
    if (found.element.states.includes("disabled")) {
      throw failed("element_not_usable", `element ${number} is disabled`);
    }
    return found;
  }

  #open(address: string) {
    const url = new URL(address, this.#url).toString();
    if (!new URL(url).pathname.startsWith(testSitePath)) {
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
    this.#url = url;
    this.#page = testSitePageOf({ url, visitedBefore: this.#visitedBefore });
    this.#visitedBefore = true;
    this.#typed.clear();
    this.#elements = [];
  }

  #elementsOf(part: SitePart): readonly FakeElement[] {
    switch (part.kind) {
      case "text": {
        return [];
      }
      case "link":
      case "button": {
        const { kind, text, href } = part;
        return [
          {
            element: { kind, name: text, states: statesOf(part) },
            click: () => {
              if (href !== undefined) {
                this.#open(href);
              }
            },
          },
        ];
      }
      case "form": {
        return [
          ...part.controls.map((control) => this.#controlOf(control)),
          {
            element: {
              kind: "button",
              name: part.submit,
              states: statesOf({}),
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

  #controlOf(control: SiteField | SiteSelect): FakeElement {
    const value = this.#valueOf(control);
    const shared = { name: control.label, states: statesOf({}) };
    return {
      element:
        control.kind === "field"
          ? { kind: "field", ...shared, ...(value === "" ? {} : { value }) }
          : {
              kind: "select",
              ...shared,
              options: control.options.map(({ text, disabled = false }) => ({
                name: text,
                states: statesOf({ disabled, selected: text === value }),
              })),
            },
      click: () => null,
      fill: (typed) => this.#typed.set(control.name, typed),
    };
  }

  #valueOf(control: SiteField | SiteSelect) {
    const first =
      control.kind === "select" ? (control.options[0]?.text ?? "") : "";
    return this.#typed.get(control.name) ?? first;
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

const fakeSession = (): BrowserSession => {
  const tab = new FakeTab();
  return {
    look: ({ screenshot }) => attempt(() => tab.look(screenshot)),
    run: (step) => attempt(() => tab.run(step)),
  };
};

export const fakeBrowserEngine = Layer.succeed(BrowserEngine, {
  facts: {
    name: "fake",
    hourCostUsd: 0,
    signsRequests: false,
    failureReasons: browserFailureReasons,
  },
  open: () => Effect.sync(fakeSession),
});
