import { Schema } from "effect";

import { BrowserFailed } from "./browser-failed.ts";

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
const HitSchema = Schema.Struct({ backendNodeId: Schema.Number });
const ObjectSchema = Schema.Struct({
  object: Schema.Struct({ objectId: Schema.String }),
});
const CallSchema = Schema.Struct({
  result: Schema.Struct({ value: Schema.optional(Schema.Unknown) }),
});

const holdsNode = `function (hit) {
  for (let node = hit; node; node = node.parentNode ?? node.host) {
    if (node === this) return true;
  }
  return false;
}`;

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

const centerOf = (quad: readonly number[]) => {
  const [left = 0, top = 0] = quad;
  const [right = 0, bottom = 0] = quad.slice(4);
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
};

export type SendToPage = (
  method: string,
  params?: Record<string, unknown>
) => Promise<unknown>;

const isRefused = (error: unknown) =>
  error instanceof BrowserFailed && error.reason === "command_refused";

export class PageNodes {
  readonly #send: SendToPage;

  constructor(send: SendToPage) {
    this.#send = send;
  }

  async clickPointOf(number: number, backendNodeId: number) {
    const objectId = await this.#objectOf(backendNodeId);
    const point = await this.#pointOf(number, backendNodeId);
    const hit = Schema.decodeUnknownSync(HitSchema)(
      await this.#send("DOM.getNodeForLocation", {
        x: Math.round(point.x),
        y: Math.round(point.y),
        includeUserAgentShadowDOM: false,
      })
    );
    const reachesElement = await this.#call(objectId, holdsNode, {
      objectId: await this.#objectOf(hit.backendNodeId),
    });
    if (reachesElement !== true) {
      throw elementFailed(
        "element_not_usable",
        `another part of the page covers element ${number}`
      );
    }
    return { point, hitNodeId: hit.backendNodeId };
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

  async #pointOf(number: number, backendNodeId: number) {
    try {
      await this.#send("DOM.scrollIntoViewIfNeeded", { backendNodeId });
      const { quads } = Schema.decodeUnknownSync(QuadsSchema)(
        await this.#send("DOM.getContentQuads", { backendNodeId })
      );
      const [quad] = quads;
      if (quad !== undefined) {
        return centerOf(quad);
      }
    } catch (error) {
      if (!isRefused(error)) {
        throw error;
      }
    }
    throw elementFailed(
      "element_not_usable",
      `element ${number} has no place on the page`
    );
  }
}
