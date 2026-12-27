import { Schema } from "effect";

import { BrowserFailed } from "./browser-failed.ts";
import { scrolledWithUndo } from "./undone-scroll.ts";

const scrollEndTimeoutMillis = 3000;
const scrollPollMillis = 100;

const typedByValue: ReadonlySet<string> = new Set([
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
  "range",
  "color",
]);

const QuadsSchema = Schema.Struct({
  quads: Schema.Array(Schema.Array(Schema.Number)),
});
const WindowSchema = Schema.Struct({
  cssLayoutViewport: Schema.Struct({
    pageX: Schema.Number,
    pageY: Schema.Number,
    clientWidth: Schema.Number,
    clientHeight: Schema.Number,
  }),
});
const HitSchema = Schema.Struct({ backendNodeId: Schema.Number });
const ObjectSchema = Schema.Struct({
  object: Schema.Struct({ objectId: Schema.String }),
});
const CallSchema = Schema.Struct({
  result: Schema.Struct({ value: Schema.optional(Schema.Unknown) }),
});

const inputTypeOf = `function () { return this.localName === "input" ? this.type : ""; }`;

const setValue = `function (value) {
  const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  set.call(this, value);
  this.dispatchEvent(new Event("input", { bubbles: true }));
  this.dispatchEvent(new Event("change", { bubbles: true }));
}`;

const chooseOption = `function (name) {
  const nameOf = (option) => option.label.replace(/\\s+/g, " ").trim();
  const index = [...this.options].findIndex((option) => nameOf(option) === name);
  if (index === -1) return false;
  this.selectedIndex = index;
  this.dispatchEvent(new Event("input", { bubbles: true }));
  this.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}`;

export const elementFailed = (
  reason: "element_not_found" | "element_not_usable",
  detail: string
) => new BrowserFailed({ reason, detail });

interface Point {
  readonly x: number;
  readonly y: number;
}

type PageWindow = (typeof WindowSchema.Type)["cssLayoutViewport"];

const shownCenterOf = (
  quad: readonly number[],
  { clientWidth, clientHeight }: PageWindow
): Point | undefined => {
  const across = quad.filter((_, index) => index % 2 === 0);
  const down = quad.filter((_, index) => index % 2 === 1);
  const left = Math.max(0, Math.min(...across));
  const right = Math.min(clientWidth, Math.max(...across));
  const top = Math.max(0, Math.min(...down));
  const bottom = Math.min(clientHeight, Math.max(...down));
  return left < right && top < bottom
    ? { x: (left + right) / 2, y: (top + bottom) / 2 }
    : undefined;
};

const isSamePoint = (one: Point | undefined, other: Point | undefined) =>
  one !== undefined && one.x === other?.x && one.y === other.y;

export type SendToPage = (
  method: string,
  params?: Record<string, unknown>
) => Promise<unknown>;

const hasNoPlace = () =>
  elementFailed("element_not_usable", "this element has no place on the page");

const isRefused = (error: unknown) =>
  error instanceof BrowserFailed && error.reason === "command_refused";

const unlessRefused = async (answer: Promise<unknown>) => {
  try {
    return await answer;
  } catch (error) {
    throw isRefused(error) ? hasNoPlace() : error;
  }
};

const ignoreRefused = async (answer: Promise<void>) => {
  try {
    await answer;
  } catch (error) {
    if (!isRefused(error)) {
      throw error;
    }
  }
};

export class PageNodes {
  readonly #send: SendToPage;

  constructor(send: SendToPage) {
    this.#send = send;
  }

  async clickPointOf(backendNodeId: number) {
    const objectId = await this.#objectOf(backendNodeId);
    const undo = await scrolledWithUndo(
      (declaration, argument) => this.#call(objectId, declaration, argument),
      async () => {
        await unlessRefused(
          this.#send("DOM.scrollIntoViewIfNeeded", { backendNodeId })
        );
      }
    );
    const point = await this.#restingPointOf(backendNodeId);
    return {
      point,
      hitNodeId: await this.#nodeAt(point),
      undoScroll: () => ignoreRefused(undo()),
    };
  }

  async takesOnlyWholeValue(backendNodeId: number) {
    const inputType = await this.#call(
      await this.#objectOf(backendNodeId),
      inputTypeOf
    );
    return typedByValue.has(String(inputType));
  }

  async setValue(backendNodeId: number, value: string) {
    await this.#call(await this.#objectOf(backendNodeId), setValue, { value });
  }

  async chooseOption(backendNodeId: number, option: string) {
    const isChosen = await this.#call(
      await this.#objectOf(backendNodeId),
      chooseOption,
      { value: option }
    );
    if (isChosen !== true) {
      throw elementFailed(
        "element_not_found",
        "the page changed its options after the last look"
      );
    }
  }

  async takesFocus(backendNodeId: number) {
    try {
      await this.#send("DOM.focus", { backendNodeId });
      return true;
    } catch (error) {
      if (isRefused(error)) {
        return false;
      }
      throw error;
    }
  }

  async #objectOf(backendNodeId: number) {
    try {
      const { object } = Schema.decodeUnknownSync(ObjectSchema)(
        await this.#send("DOM.resolveNode", { backendNodeId })
      );
      return object.objectId;
    } catch (error) {
      if (isRefused(error)) {
        throw elementFailed(
          "element_not_found",
          "the page changed after the last look"
        );
      }
      throw error;
    }
  }

  async #call(
    objectId: string,
    functionDeclaration: string,
    argument?: Record<string, unknown>
  ) {
    const { result } = Schema.decodeUnknownSync(CallSchema)(
      await this.#send("Runtime.callFunctionOn", {
        objectId,
        functionDeclaration,
        arguments: argument === undefined ? [] : [argument],
        returnByValue: true,
        userGesture: true,
      })
    );
    return result.value;
  }

  async #window() {
    return Schema.decodeUnknownSync(WindowSchema)(
      await this.#send("Page.getLayoutMetrics")
    ).cssLayoutViewport;
  }

  async #nodeAt({ x, y }: Point) {
    const { pageX, pageY } = await this.#window();
    return Schema.decodeUnknownSync(HitSchema)(
      await unlessRefused(
        this.#send("DOM.getNodeForLocation", {
          x: Math.round(x + pageX),
          y: Math.round(y + pageY),
          includeUserAgentShadowDOM: false,
        })
      )
    ).backendNodeId;
  }

  async #restingPointOf(backendNodeId: number) {
    const deadline = Date.now() + scrollEndTimeoutMillis;
    let last: Point | undefined;
    let point = await this.#shownPointOf(backendNodeId);
    while (!isSamePoint(point, last) && Date.now() < deadline) {
      last = point;
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(scrollPollMillis);
      // oxlint-disable-next-line no-await-in-loop
      point = await this.#shownPointOf(backendNodeId);
    }
    if (point === undefined) {
      throw hasNoPlace();
    }
    return point;
  }

  async #shownPointOf(backendNodeId: number) {
    const { quads } = Schema.decodeUnknownSync(QuadsSchema)(
      await unlessRefused(this.#send("DOM.getContentQuads", { backendNodeId }))
    );
    const pageWindow = await this.#window();
    return quads
      .map((quad) => shownCenterOf(quad, pageWindow))
      .find((point) => point !== undefined);
  }
}
