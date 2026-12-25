import { Card } from "./card";
import type { CardContent } from "./card";
import type { Line } from "./conversations";
import {
  arrive,
  fadeIn,
  glideFrom,
  growFrom,
  leave,
  leaveForGood,
  sharpen,
  shrinkPaperFrom,
  stopMotionOf,
} from "./motion";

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

const bottomOf = (row: HTMLElement) => row.offsetTop + row.offsetHeight;

const settle = (bubble: HTMLElement, words: string) => {
  const body = elementOf("body", "<p></p>");
  const text = body.firstElementChild as HTMLElement;
  text.textContent = words;
  bubble.replaceChildren(body);
  body.style.width = `${Math.ceil(wordsBoxOf(text).width)}px`;
  return body;
};

interface Start {
  box: DOMRect;
  color: string;
  backgroundColor: string;
}

const startOf = (element: HTMLElement): Start => {
  const { color, backgroundColor } = getComputedStyle(element);
  return { box: wordsBoxOf(element), color, backgroundColor };
};

const addCard = (bubble: HTMLElement, content: CardContent) => {
  const card = new Card(content);
  bubble.classList.add("is-card");
  bubble.replaceChildren(card.body);
  return card;
};

const flyFrom = (
  { box, color, backgroundColor }: Start,
  bubble: HTMLElement
) => {
  const end = wordsBoxOf(bubble);
  glideFrom(bubble, box.left - end.left, box.top - end.top);
  bubble.animate([{ backgroundColor, color }, {}], {
    duration: 240,
    easing: "ease",
  });
};

export class Thread {
  private readonly room: HTMLElement;
  private readonly typed: HTMLElement;
  private readonly composer: HTMLElement;
  private readonly draft: HTMLElement;

  constructor(room: HTMLElement, composer: HTMLElement) {
    this.room = room;
    this.composer = composer;
    this.typed = composer.querySelector(".typed") as HTMLElement;
    this.draft = this.typed.parentElement as HTMLElement;
  }

  leave(shift: number) {
    leave(this.room, shift);
    if (this.hasDraft) {
      leave(this.draft);
    }
  }

  clear() {
    const hadDraft = this.hasDraft;
    stopMotionOf(this.room);
    stopMotionOf(this.draft);
    this.room.replaceChildren();
    this.write("");
    if (hadDraft) {
      sharpen(this.draft);
    }
  }

  fill(lines: readonly Line[]) {
    this.clear();
    fadeIn(this.room);
    for (const line of lines) {
      if (line.from === "time") {
        this.addTime(line.words);
      } else if (line.from === "you") {
        this.addYours(line.words);
      } else if (line.from === "billy") {
        settle(this.addBubble("billy"), line.words);
      } else if (line.from === "card") {
        addCard(this.addBubble("billy"), line).finish();
      }
    }
  }

  write(words: string) {
    this.changeDraft(() => {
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
    const start = startOf(this.typed);
    const bubble = this.changeDraft(() => {
      this.typed.textContent = "";
      this.composer.classList.remove("has-words");
      return this.addYours(words);
    });
    flyFrom(start, bubble);
    sharpen(this.draft);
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

  finishTyping(bubble: HTMLElement, words: string) {
    sharpen(this.unfold(bubble, () => settle(bubble, words)));
  }

  openCard(bubble: HTMLElement, content: CardContent) {
    let card: Card | undefined;
    const body = this.unfold(bubble, () => {
      card = addCard(bubble, content);
      return card.body;
    });
    bubble.animate([{ backgroundColor: "var(--color-paper-fill)" }, {}], {
      duration: 240,
      easing: "ease",
    });
    sharpen(body);
    return card as unknown as Card;
  }

  private unfold(bubble: HTMLElement, fill: () => HTMLElement) {
    const { offsetWidth: width, offsetHeight: height } = bubble;
    const typing = bubble.firstElementChild as HTMLElement;
    const body = this.glide(fill);
    growFrom(bubble, { width, height });
    glideFrom(body, 0, bubble.offsetHeight - height);
    typing.classList.add("is-leaving");
    bubble.append(typing);
    leaveForGood(typing);
    return body;
  }

  private get hasDraft() {
    return this.typed.textContent !== "";
  }

  private changeDraft<Result>(change: () => Result): Result {
    const { offsetWidth: width, offsetHeight: height } = this.composer;
    const result = this.glide(change);
    const grown = this.composer.offsetHeight - height;
    if (grown > 0) {
      growFrom(this.composer, { width, height });
      glideFrom(this.draft, 0, grown);
    } else if (grown < 0) {
      shrinkPaperFrom(this.composer, -grown);
    }
    return result;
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

  private glide<Result>(change: () => Result): Result {
    const places = ([...this.room.children] as HTMLElement[]).map((row) => ({
      row,
      restsAt: bottomOf(row),
      seenAt: row.getBoundingClientRect().bottom,
    }));
    const result = change();
    for (const { row, restsAt, seenAt } of places) {
      if (row.isConnected && bottomOf(row) !== restsAt) {
        stopMotionOf(row);
        glideFrom(row, 0, seenAt - row.getBoundingClientRect().bottom);
      }
    }
    return result;
  }
}
