import { textWithoutControlKeys } from "./browser-step.ts";

const scrollPixels = 700;

export const browserWindow = { width: 1366, height: 900 };

export interface Point {
  readonly x: number;
  readonly y: number;
}

type SendToPage = (
  method: string,
  params: Record<string, unknown>
) => Promise<unknown>;

export class PageInput {
  readonly #send: SendToPage;

  constructor(send: SendToPage) {
    this.#send = send;
  }

  moveTo(point: Point) {
    return this.#mouse("mouseMoved", point);
  }

  async press(point: Point) {
    await this.#mouse("mousePressed", point);
    await this.#mouse("mouseReleased", point);
  }

  async replaceText(text: string) {
    await this.#key("a", ["selectAll"]);
    await this.#key("Backspace", ["deleteBackward"]);
    await Promise.all(
      Array.from(textWithoutControlKeys(text), (character) =>
        this.#pressCharacter(character)
      )
    );
  }

  scroll(direction: "down" | "up") {
    return this.#send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: browserWindow.width / 2,
      y: browserWindow.height / 2,
      deltaX: 0,
      deltaY: direction === "down" ? scrollPixels : -scrollPixels,
    });
  }

  #mouse(type: "mouseMoved" | "mousePressed" | "mouseReleased", point: Point) {
    return this.#send("Input.dispatchMouseEvent", {
      type,
      ...point,
      ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }),
    });
  }

  #pressCharacter(character: string) {
    return Promise.all([
      this.#send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: character,
        text: character,
      }),
      this.#send("Input.dispatchKeyEvent", { type: "keyUp", key: character }),
    ]);
  }

  async #key(key: string, commands: readonly string[]) {
    await this.#send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
      commands,
    });
    await this.#send("Input.dispatchKeyEvent", { type: "keyUp", key });
  }
}
