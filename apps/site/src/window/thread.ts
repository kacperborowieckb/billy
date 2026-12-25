import type { Line, Page } from "./conversations";
import { PageCard } from "./page-card";

const scrolling = "cubic-bezier(0.25, 1, 0.5, 1)";
const landing = "cubic-bezier(0.22, 1, 0.36, 1)";
const dots = '<span class="dots"><i></i><i></i><i></i></span>';

const elementOf = (className: string, html = "") => {
  const element = document.createElement("div");
  element.className = className;
  element.innerHTML = html;
  return element;
};

const wordsBoxOf = (body: Element) => {
  const words = document.createRange();
  words.selectNodeContents(body);
  return words.getBoundingClientRect();
};

const settle = (bubble: HTMLElement, words: string) => {
  const body = elementOf("body", "<p></p>");
  const text = body.firstElementChild as HTMLElement;
  text.textContent = words;
  bubble.replaceChildren(body);
  body.style.width = `${Math.ceil(wordsBoxOf(text).width)}px`;
  return body;
};

const arrive = (element: HTMLElement) => {
  element.animate(
    [{ opacity: 0, transform: "translateY(8px) scale(0.92)" }, {}],
    { duration: 420, easing: landing }
  );
};

const flyFrom = (start: DOMRect, bubble: HTMLElement) => {
  const end = wordsBoxOf(bubble);
  bubble.animate(
    [
      {
        transform: `translate(${start.left - end.left}px, ${start.top - end.top}px)`,
      },
      { transform: "none" },
    ],
    { duration: 480, easing: landing }
  );
  bubble.animate(
    [{ backgroundColor: "transparent", color: "var(--color-paper-ink)" }, {}],
    { duration: 240, easing: "ease-out" }
  );
};

export const finishTyping = (bubble: HTMLElement, words: string) => {
  const { width, height } = bubble.getBoundingClientRect();
  const body = settle(bubble, words);
  const full = bubble.getBoundingClientRect();
  bubble.animate(
    [
      { width: `${width}px`, height: `${height}px`, overflow: "hidden" },
      {
        width: `${full.width}px`,
        height: `${full.height}px`,
        overflow: "hidden",
      },
    ],
    { duration: 380, easing: landing }
  );
  body.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 300,
    easing: "ease",
  });
};

export class Thread {
  private readonly room: HTMLElement;
  private readonly typed: HTMLElement;
  private readonly composer: HTMLElement;

  constructor(room: HTMLElement, composer: HTMLElement) {
    this.room = room;
    this.composer = composer;
    this.typed = composer.querySelector(".typed") as HTMLElement;
  }

  clear() {
    this.room.replaceChildren();
    this.write("");
  }

  fill(lines: readonly Line[]) {
    this.clear();
    for (const line of lines) {
      if (line.from === "time") {
        this.addTime(line.words);
      } else if (line.from === "you") {
        this.addYours(line.words);
      } else if (line.from === "billy") {
        settle(this.addBubble("billy"), line.words);
      } else if (line.from === "choices") {
        this.addYours(line.words[line.picked]);
      } else if (line.from === "page") {
        this.addPage(line).complete();
      }
    }
  }

  write(words: string) {
    this.glide(() => {
      this.typed.textContent = words;
      this.composer.classList.toggle("has-words", words !== "");
    });
  }

  press(isPressed: boolean) {
    this.composer.classList.toggle("is-pressed", isPressed);
  }

  time(words: string) {
    arrive(this.glide(() => this.addTime(words)));
  }

  send(words: string) {
    const start = wordsBoxOf(this.typed);
    const bubble = this.glide(() => {
      this.typed.textContent = "";
      this.composer.classList.remove("has-words");
      return this.addYours(words);
    });
    flyFrom(start, bubble);
  }

  startTyping() {
    const bubble = this.glide(() => {
      const added = this.addBubble("billy");
      added.innerHTML = dots;
      return added;
    });
    arrive(bubble);
    return bubble;
  }

  openPage(page: Page) {
    const card = this.glide(() => this.addPage(page));
    arrive(card.body.parentElement as HTMLElement);
    return card;
  }

  offer(words: readonly string[]) {
    const row = this.glide(() => this.addChoices(words));
    arrive(row);
    return row;
  }

  pick(choices: HTMLElement, index: number) {
    const chip = choices.children[index] as HTMLElement;
    const start = wordsBoxOf(chip);
    const words = chip.textContent ?? "";
    flyFrom(
      start,
      this.glide(() => {
        choices.remove();
        return this.addYours(words);
      })
    );
  }

  private addTime(words: string) {
    const time = document.createElement("time");
    time.textContent = words;
    this.room.append(time);
    return time;
  }

  private addBubble(from: "you" | "billy") {
    const row = elementOf(`row ${from}`);
    const bubble = elementOf("bubble");
    row.append(bubble);
    this.room.append(row);
    return bubble;
  }

  private addYours(words: string) {
    const bubble = this.addBubble("you");
    settle(bubble, words);
    return bubble;
  }

  private addPage(page: Page) {
    const card = new PageCard(page);
    const bubble = this.addBubble("billy");
    bubble.classList.add("is-page");
    bubble.append(card.body);
    return card;
  }

  private addChoices(words: readonly string[]) {
    const row = elementOf("choices");
    for (const word of words) {
      const chip = document.createElement("span");
      chip.textContent = word;
      row.append(chip);
    }
    this.room.append(row);
    return row;
  }

  private glide<Result>(change: () => Result): Result {
    const tops = new Map(
      [...this.room.children].map((row) => [
        row,
        row.getBoundingClientRect().top,
      ])
    );
    const result = change();
    for (const [row, top] of tops) {
      if (!row.isConnected) {
        continue;
      }
      const running = row.getAnimations();
      for (const animation of running) {
        animation.cancel();
      }
      const distance = top - row.getBoundingClientRect().top;
      if (Math.abs(distance) > 0.5) {
        row.animate(
          [{ transform: `translateY(${distance}px)` }, { transform: "none" }],
          { duration: 550, easing: scrolling }
        );
      }
    }
    return result;
  }
}
