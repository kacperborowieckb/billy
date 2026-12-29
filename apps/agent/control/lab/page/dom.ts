type Child = Node | string;

interface Attributes {
  readonly className?: string;
  readonly href?: string;
}

export const element = <Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  attributes: Attributes = {},
  ...children: readonly Child[]
): HTMLElementTagNameMap[Tag] => {
  const made = document.createElement(tag);
  Object.assign(made, attributes);
  made.append(...children);
  return made;
};

export const paragraph = (text: string, className = "") =>
  element("p", { className }, text);

export const textBlock = (text: string) => element("pre", {}, text);

export const markLine = (text: string) => paragraph(text, "mark");

export const folded = (title: string, ...children: readonly Child[]) =>
  element("details", {}, element("summary", {}, title), ...children);

export const unfolded = (title: string, ...children: readonly Child[]) => {
  const made = folded(title, ...children);
  made.open = true;
  return made;
};

export const foldedUntilOpened = (title: string, build: () => Child) => {
  const made = folded(title);
  made.addEventListener("toggle", () => made.append(build()), { once: true });
  return made;
};

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const button = (title: string, onPress: () => void | Promise<void>) => {
  const made = element("button", {}, title);
  made.type = "button";
  made.addEventListener("click", async () => {
    made.disabled = true;
    try {
      await onPress();
    } catch (error) {
      made.after(markLine(errorText(error)));
    } finally {
      made.disabled = false;
    }
  });
  return made;
};

export const labelled = (title: string, field: HTMLElement) =>
  element("label", {}, `${title} `, field);

export const wordsOf = (code: string) => code.replaceAll("_", " ");

export const readableJson = (text: string) => {
  try {
    return JSON.stringify(JSON.parse(text), undefined, 2);
  } catch {
    return text;
  }
};

export const localTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  });

export const costText = (costUsd: number | null) =>
  costUsd === null ? "no cost kept" : `$${costUsd.toFixed(5)}`;
