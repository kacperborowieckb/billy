import type { BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";

const nameIn = (look: BrowserLook | undefined) => (number: number) =>
  JSON.stringify(
    look?.elements.find((element) => element.number === number)?.name ?? ""
  );

export const readingText = "reading the page";

export const doingTextOf = (
  step: BrowserStep,
  look: BrowserLook | undefined
) => {
  const nameOf = nameIn(look);
  switch (step._tag) {
    case "Open": {
      return "opening a page";
    }
    case "Click": {
      return `clicking ${nameOf(step.element)}`;
    }
    case "Type": {
      return `typing ${JSON.stringify(step.text)} in ${nameOf(step.element)}`;
    }
    case "Choose": {
      return `choosing ${JSON.stringify(step.option)} in ${nameOf(step.element)}`;
    }
    case "Scroll": {
      return `scrolling ${step.direction}`;
    }
    case "Back": {
      return "going back";
    }
    default: {
      return step satisfies never;
    }
  }
};

export const stepTextOf = (
  step: BrowserStep,
  look: BrowserLook | undefined
) => {
  const nameOf = nameIn(look);
  switch (step._tag) {
    case "Open": {
      return `open ${step.url}`;
    }
    case "Click": {
      return `click ${nameOf(step.element)}`;
    }
    case "Type": {
      return `type ${JSON.stringify(step.text)} in ${nameOf(step.element)}`;
    }
    case "Choose": {
      return `choose ${JSON.stringify(step.option)} in ${nameOf(step.element)}`;
    }
    case "Scroll": {
      return `scroll ${step.direction}`;
    }
    case "Back": {
      return "go back";
    }
    default: {
      return step satisfies never;
    }
  }
};
