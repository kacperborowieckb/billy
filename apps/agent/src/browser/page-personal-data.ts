import type { ElementKind } from "./browser-look.ts";
import { attributeIs } from "./page-node-traits.ts";
import type { PageNode } from "./page-snapshot.ts";
import { personalDataOf } from "./personal-data.ts";
import type { PersonalDataKind } from "./personal-data.ts";
import type { SeenPage } from "./seen-page.ts";

export class PagePersonalData {
  readonly #page: SeenPage;
  readonly #ofForms = new Map<PageNode, PersonalDataKind>();

  constructor(page: SeenPage) {
    this.#page = page;
    this.#seeFormsWithPersonalData();
  }

  askedBy(node: PageNode) {
    const kind = this.#page.ownKindOf(node);
    if (kind !== "field" && kind !== "select") {
      return;
    }
    const label = this.#page.labelOf(node);
    return personalDataOf({
      type: node.attributes.get("type"),
      autocomplete: node.attributes.get("autocomplete"),
      role: node.attributes.get("role"),
      words:
        kind === "select"
          ? []
          : [
              node.attributes.get("aria-label"),
              label === undefined ? undefined : this.#page.textOf(label),
              node.attributes.get("placeholder"),
              node.attributes.get("title"),
              node.attributes.get("name"),
              node.attributes.get("id"),
            ],
    });
  }

  askedByFormOf(node: PageNode, kind: ElementKind) {
    const href = node.attributes.get("href") ?? "";
    const canSend =
      kind === "button" ||
      kind === "file_upload" ||
      (kind === "link" && /^(?:#|javascript:)/iu.test(href.trim()));
    const form = canSend ? this.#formOf(node) : undefined;
    return form === undefined ? undefined : this.#ofForms.get(form);
  }

  #seeFormsWithPersonalData() {
    for (const { node, visible } of this.#page.nodes) {
      const form = visible ? this.#formOf(node) : undefined;
      const personalData = form === undefined ? undefined : this.askedBy(node);
      if (
        form !== undefined &&
        personalData !== undefined &&
        !this.#ofForms.has(form)
      ) {
        this.#ofForms.set(form, personalData);
      }
    }
  }

  #formOf(node: PageNode): PageNode | undefined {
    const formId = node.attributes.get("form");
    if (formId !== undefined) {
      return this.#page.nodes.find(
        ({ node: candidate }) =>
          candidate.name === "form" && attributeIs(candidate, "id", formId)
      )?.node;
    }
    let around = node.parent;
    while (around !== undefined && around.name !== "form") {
      around = around.parent;
    }
    return around;
  }
}
