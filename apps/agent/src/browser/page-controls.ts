import type { ElementKind } from "./browser-look.ts";
import {
  addressHasLastingEffect,
  answersCookies,
  isAboutCookies,
  isAboutPrivacy,
  isAboutVote,
} from "./control-words.ts";
import { attributeIs, isOptionRole } from "./page-node-traits.ts";
import { isSubmitButton } from "./page-personal-data.ts";
import type { PagePersonalData } from "./page-personal-data.ts";
import type { PageNode } from "./page-snapshot.ts";
import { searchesWith } from "./personal-data.ts";
import type { SeenPage } from "./seen-page.ts";
import type { ControlTraits } from "./tap-reason.ts";

const maxCookieDialogCharacters = 3000;
const maxQuestionCharacters = 300;

const valueTypes: ReadonlySet<string> = new Set([
  "number",
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
  "range",
  "color",
]);

const isPageRoot = ({ name }: PageNode) =>
  name === "body" || name === "html" || name === "#document";

const isWebHref = (href: string) =>
  href !== "" &&
  (!/^[a-z][a-z\d+.-]*:/iu.test(href) || /^https?:/iu.test(href));

const opensOtherProgram = (href: string) => /^(?:mailto|tel|sms):/iu.test(href);

const isButton = (node: PageNode) =>
  node.name === "button" || attributeIs(node, "role", "button");

const isInDialog = (node: PageNode): boolean =>
  node.name === "dialog" ||
  attributeIs(node, "role", "dialog") ||
  attributeIs(node, "role", "alertdialog") ||
  (node.parent !== undefined && isInDialog(node.parent));

const holdsNode = (node: PageNode, wanted: PageNode): boolean =>
  node === wanted || node.children.some((child) => holdsNode(child, wanted));

const opensPart = ({ name, attributes }: PageNode) => {
  const popup = attributes.get("aria-haspopup");
  return (
    name === "summary" ||
    attributes.has("aria-expanded") ||
    (popup !== undefined && popup !== "false")
  );
};

const writesOf = (
  node: PageNode,
  names: readonly string[]
): ControlTraits["writes"] => {
  const type = node.attributes.get("type")?.toLowerCase() ?? "";
  if (
    type === "search" ||
    attributeIs(node, "role", "searchbox") ||
    searchesWith(names)
  ) {
    return "search";
  }
  if (valueTypes.has(type)) {
    return "value";
  }
  return node.name === "input" || attributeIs(node, "role", "combobox")
    ? "line"
    : "text";
};

export class PageControls {
  readonly #page: SeenPage;
  readonly #personalData: PagePersonalData;
  readonly #texts = new Map<PageNode, string>();
  readonly #ids: ReadonlySet<string>;

  constructor(page: SeenPage, personalData: PagePersonalData) {
    this.#page = page;
    this.#personalData = personalData;
    this.#ids = new Set(
      page.nodes.flatMap(({ node }) => node.attributes.get("id") ?? [])
    );
  }

  traitsOf(
    node: PageNode,
    { kind, name }: { readonly kind: ElementKind; readonly name: string }
  ): ControlTraits {
    const isField = kind === "field";
    const names = isField
      ? this.#fieldNamesOf(node, name)
      : this.#clickedNamesOf(node, name);
    const personalFields = this.#personalData.fieldsNear(node);
    return {
      kind,
      names,
      personalFields,
      leadsToAddress: this.#leadsToAddress(node, personalFields),
      addressNamesEffect: addressHasLastingEffect(
        node.attributes.get("href")?.trim() ?? ""
      ),
      submits: this.#submitsOf(node),
      opensPart: opensPart(node),
      isOption: isOptionRole(node.attributes.get("role")),
      answersCookieDialog:
        answersCookies(names) && this.#isInCookieDialog(node),
      isInVote: isAboutVote(this.#textNear(node, maxQuestionCharacters)),
      writes: isField ? writesOf(node, names) : "nothing",
    };
  }

  #textOf(node: PageNode) {
    const known = this.#texts.get(node);
    if (known !== undefined) {
      return known;
    }
    const text = this.#page.textOf(node);
    this.#texts.set(node, text);
    return text;
  }

  #fieldNamesOf(node: PageNode, name: string) {
    return [
      name,
      ...this.#personalData
        .wordsOfField(node)
        .filter((words) => words !== undefined),
    ];
  }

  #clickedNamesOf(node: PageNode, name: string) {
    return [
      name,
      this.#textOf(node),
      ...["aria-label", "title", "value"].flatMap(
        (attribute) => node.attributes.get(attribute) ?? []
      ),
    ];
  }

  #leadsToAddress(
    node: PageNode,
    personalFields: ControlTraits["personalFields"]
  ) {
    const href = node.attributes.get("href")?.trim();
    if (href === undefined) {
      return false;
    }
    if (opensOtherProgram(href)) {
      return true;
    }
    if (!isWebHref(href)) {
      return false;
    }
    const fragmentAt = href.indexOf("#");
    if (fragmentAt === -1) {
      return true;
    }
    return (
      this.#ids.has(href.slice(fragmentAt + 1)) ||
      (fragmentAt > 0 && personalFields === "none")
    );
  }

  #submitsOf(node: PageNode): ControlTraits["submits"] {
    const form = this.#personalData.formOf(node);
    if (form === undefined || !isSubmitButton(node)) {
      return "nothing";
    }
    if (this.#personalData.asksInForm(form)) {
      return "personal_form";
    }
    const method = form.attributes.get("method")?.toLowerCase();
    return method === "post" ? "post_form" : "form";
  }

  #isInCookieDialog(node: PageNode) {
    let around = node.parent;
    while (
      around !== undefined &&
      !isPageRoot(around) &&
      !this.#holdsPersonalField(around) &&
      this.#textOf(around).length <= maxCookieDialogCharacters
    ) {
      if (this.#speaksOfCookies(around)) {
        return isInDialog(around) || this.#answersPartOf(around, node);
      }
      around = around.parent;
    }
    return false;
  }

  #textApartFromControls(node: PageNode): string {
    if (node.isText) {
      return this.#textOf(node);
    }
    return node.name === "a" || isButton(node)
      ? ""
      : node.children
          .map((child) => this.#textApartFromControls(child))
          .join(" ")
          .trim();
  }

  #speaksOfCookies(node: PageNode) {
    return isAboutCookies(this.#textApartFromControls(node));
  }

  #answersPartOf(banner: PageNode, node: PageNode) {
    return banner.children.every((part) => {
      const text = this.#textApartFromControls(part);
      return (
        text === "" ||
        (isAboutPrivacy(text) &&
          (holdsNode(part, node) || !this.#holdsCookieAnswer(part)))
      );
    });
  }

  #holdsCookieAnswer(node: PageNode): boolean {
    return isButton(node)
      ? this.#page.isVisible(node) && answersCookies([this.#textOf(node)])
      : node.children.some((child) => this.#holdsCookieAnswer(child));
  }

  #holdsPersonalField(node: PageNode): boolean {
    return (
      (this.#page.isVisible(node) &&
        this.#personalData.askedBy(node) !== undefined) ||
      node.children.some((child) => this.#holdsPersonalField(child))
    );
  }

  #textNear(node: PageNode, maxCharacters: number) {
    let near = this.#textOf(node);
    let around = node.parent;
    while (around !== undefined) {
      const text = this.#textOf(around);
      if (text.length > maxCharacters) {
        break;
      }
      near = text;
      around = around.parent;
    }
    return near;
  }
}
