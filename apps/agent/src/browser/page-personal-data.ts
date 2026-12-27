import { attributeIs } from "./page-node-traits.ts";
import type { PageNode } from "./page-snapshot.ts";
import { personalDataOf } from "./personal-data.ts";
import type { PersonalDataKind } from "./personal-data.ts";
import type { SeenPage } from "./seen-page.ts";
import type { PersonalFields } from "./tap-reason.ts";

const submitTypes: ReadonlySet<string> = new Set(["submit", "image"]);

export const isSubmitButton = ({ name, attributes }: PageNode) => {
  const type = attributes.get("type")?.toLowerCase();
  return (
    (name === "button" && (type === undefined || type === "submit")) ||
    (name === "input" && submitTypes.has(type ?? ""))
  );
};

export class PagePersonalData {
  readonly #page: SeenPage;
  readonly #ofForms = new Map<PageNode, PersonalDataKind[]>();
  readonly #formsWithSubmit = new Set<PageNode>();
  readonly #numbersOfForms = new Map<PageNode, number>();
  #isAskedWithNoForm = false;

  constructor(page: SeenPage) {
    this.#page = page;
    this.#seeForms();
  }

  askedBy(node: PageNode) {
    const kind = this.#page.ownKindOf(node);
    if (kind !== "field" && kind !== "select") {
      return;
    }
    return personalDataOf({
      type: node.attributes.get("type"),
      autocomplete: node.attributes.get("autocomplete"),
      role: node.attributes.get("role"),
      words: kind === "select" ? [] : this.wordsOfField(node),
    });
  }

  wordsOfField(node: PageNode): readonly (string | undefined)[] {
    const label = this.#page.labelOf(node);
    return [
      node.attributes.get("aria-label"),
      label === undefined ? undefined : this.#page.textOf(label),
      node.attributes.get("placeholder"),
      node.attributes.get("title"),
      node.attributes.get("name"),
      node.attributes.get("id"),
    ];
  }

  fieldsNear(node: PageNode): PersonalFields {
    const form = this.formOf(node);
    if (this.asksInForm(form)) {
      return "around";
    }
    const others = [...this.#ofForms].filter(
      ([other, kinds]) => !this.#isNewsletter(other, kinds)
    );
    const canBelongToNode =
      this.#isAskedWithNoForm || others.some(([other]) => !this.#sends(other));
    if (canBelongToNode && form === undefined) {
      return "around";
    }
    return canBelongToNode || others.length > 0 ? "elsewhere_on_page" : "none";
  }

  formOf(node: PageNode): PageNode | undefined {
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

  numberOfFormOf(node: PageNode) {
    const form = this.formOf(node);
    if (form === undefined) {
      return;
    }
    const known = this.#numbersOfForms.get(form);
    if (known !== undefined) {
      return known;
    }
    const number = this.#numbersOfForms.size + 1;
    this.#numbersOfForms.set(form, number);
    return number;
  }

  asksInForm(form: PageNode | undefined) {
    return form !== undefined && this.#ofForms.has(form);
  }

  #sends(form: PageNode) {
    return this.#formsWithSubmit.has(form);
  }

  #isNewsletter(form: PageNode, kinds: readonly PersonalDataKind[]) {
    return this.#sends(form) && kinds.length === 1 && kinds[0] === "email";
  }

  #seeForms() {
    for (const { node, visible } of this.#page.nodes) {
      if (!visible) {
        continue;
      }
      const form = this.formOf(node);
      if (form !== undefined && isSubmitButton(node)) {
        this.#formsWithSubmit.add(form);
      }
      const personalData = this.askedBy(node);
      if (personalData === undefined) {
        continue;
      }
      if (form === undefined) {
        this.#isAskedWithNoForm = true;
      } else {
        this.#ofForms.set(form, [
          ...(this.#ofForms.get(form) ?? []),
          personalData,
        ]);
      }
    }
  }
}
