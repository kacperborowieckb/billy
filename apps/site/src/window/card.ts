import { viewOf } from "./blocks";
import type { Block, BlockView } from "./blocks";
import { glideFrom, growFrom, swap } from "./motion";

export interface Ask {
  yes: string;
  doing: string;
  done: string;
  no: string;
  otherwise: string;
}

export interface CardContent {
  title: string;
  blocks: readonly Block[];
  ask?: Ask;
}

const tick =
  '<svg class="tick" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.4 5 8.8l4.6-5.2"></path></svg>';

export class Card {
  readonly body: HTMLElement;
  readonly answer: Promise<boolean>;
  isLedByVisitor = false;
  private readonly ask?: Ask;
  private readonly views: readonly BlockView[];
  private readonly yes?: HTMLElement;
  private readonly label?: HTMLElement;

  constructor({ title, blocks, ask }: CardContent) {
    this.ask = ask;
    this.body = document.createElement("div");
    this.body.className = "card";
    this.body.innerHTML = `<p class="title">${title}</p>`;
    this.views = blocks.map((block) =>
      viewOf(block, (action) => this.say(action))
    );
    this.body.append(...this.views.map(({ element }) => element));
    this.body.addEventListener("click", ({ isTrusted }) => {
      this.isLedByVisitor ||= isTrusted;
    });
    this.body.addEventListener("focusin", ({ target }) => {
      this.isLedByVisitor ||= (target as Element).matches(":focus-visible");
    });
    const { promise, resolve } = Promise.withResolvers<boolean>();
    this.answer = promise;
    if (ask) {
      this.body.insertAdjacentHTML(
        "beforeend",
        `<div class="ask"><button type="button" class="yes"><span class="says"><span>${ask.yes}</span></span></button><button type="button" class="no">${ask.no}</button></div><p class="outcome" role="status"></p>`
      );
      this.yes = this.body.querySelector(".yes") as HTMLElement;
      this.label = this.yes.querySelector(".says > span") as HTMLElement;
      this.yes.addEventListener("click", () => resolve(true));
      this.yes.nextElementSibling?.addEventListener("click", () =>
        resolve(false)
      );
    }
  }

  get isAimedAt() {
    return this.body.querySelector("button:hover") !== null;
  }

  explore() {
    for (const { explore } of this.views) {
      explore?.();
    }
  }

  press(isPressed: boolean) {
    this.yes?.classList.toggle("is-pressed", isPressed);
  }

  start() {
    this.conclude(this.ask?.doing ?? "");
  }

  finish() {
    for (const { settle } of this.views) {
      settle?.();
    }
    this.conclude(this.ask?.done ?? "", tick);
  }

  decline() {
    this.conclude(this.ask?.no ?? "");
  }

  private conclude(result: string, mark = "") {
    for (const part of this.body.querySelectorAll<HTMLElement>(
      ".choice, .no"
    )) {
      part.inert = true;
    }
    this.widenButton();
    this.say(`${mark}${result}`);
    this.tellVisitor(result);
  }

  private tellVisitor(result: string) {
    const outcome = this.body.querySelector(".outcome");
    if (outcome && this.isLedByVisitor) {
      outcome.textContent = result;
    }
  }

  private widenButton() {
    const { yes } = this;
    if (!yes || yes.classList.contains("is-status")) {
      return;
    }
    const { offsetWidth: width, offsetHeight: height } = yes;
    yes.classList.add("is-status");
    yes.ariaDisabled = "true";
    growFrom(yes, { width, height });
    glideFrom(
      yes.firstElementChild as HTMLElement,
      (width - yes.offsetWidth) / 2,
      0
    );
  }

  private say(words: string) {
    const { label } = this;
    if (label) {
      swap(label, () => {
        label.innerHTML = words;
      });
    }
  }
}
