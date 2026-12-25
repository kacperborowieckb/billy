import type { Page } from "./conversations";

const pointerShape =
  '<svg class="pointer" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 1.5 13.5 7 8.4 8.6 6.2 13.5z"></path></svg>';
const tick =
  '<svg class="tick" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.4 5 8.8l4.6-5.2"></path></svg>';

export class PageCard {
  readonly body: HTMLElement;
  private readonly page: Page;
  private readonly items: HTMLElement[];
  private readonly button: HTMLElement;
  private readonly pointer: HTMLElement;

  constructor(page: Page) {
    this.page = page;
    this.body = document.createElement("div");
    this.body.className = "page";
    this.body.innerHTML = `<div class="address"></div>${page.items
      .map(
        () =>
          `<div class="item">${tick}<span class="item-name"></span><span class="item-note"></span></div>`
      )
      .join("")}<div class="submit"></div>${pointerShape}`;
    this.items = [...this.body.querySelectorAll<HTMLElement>(".item")];
    for (const [index, item] of this.items.entries()) {
      const [name, note] = page.items[index];
      (item.querySelector(".item-name") as HTMLElement).textContent = name;
      (item.querySelector(".item-note") as HTMLElement).textContent = note;
    }
    this.button = this.body.querySelector(".submit") as HTMLElement;
    this.button.textContent = page.button;
    this.pointer = this.body.querySelector(
      ".pointer"
    ) as unknown as HTMLElement;
    (this.body.firstElementChild as HTMLElement).textContent = page.address;
  }

  pointAtItem(index: number) {
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } =
      this.items[index];
    this.pointAt(
      offsetLeft + offsetWidth * 0.6,
      offsetTop + offsetHeight * 0.55
    );
  }

  pointAtButton() {
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = this.button;
    this.pointAt(
      offsetLeft + offsetWidth * 0.7,
      offsetTop + offsetHeight * 0.55
    );
  }

  choose(index: number) {
    this.items[index].classList.add("is-chosen");
  }

  press(isPressed: boolean) {
    this.button.classList.toggle("is-pressed", isPressed);
  }

  finish() {
    this.press(false);
    this.button.classList.add("is-done");
    this.button.innerHTML = tick;
    this.button.append(this.page.done);
    this.pointer.classList.add("is-away");
  }

  complete() {
    for (const index of this.page.chosen) {
      this.choose(index);
    }
    this.finish();
  }

  private pointAt(x: number, y: number) {
    this.pointer.style.transform = `translate(${x}px, ${y}px)`;
  }
}
