import { Effect, Layer } from "effect";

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
} from "../../src/browser/browser-look.ts";
import type { BrowserStep } from "../../src/browser/browser-step.ts";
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
  testSitePageOf,
  testSitePath,
} from "./test-site.ts";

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

const blankPage: SitePage = { status: 200, title: "", parts: [] };

class FakeTab {
  readonly #typed = new Map<string, string>();
  #earlier: string[] = [];
  #url: string | undefined;
  #page = blankPage;
  #shownAt = 0;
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
        fill(step.text);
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
