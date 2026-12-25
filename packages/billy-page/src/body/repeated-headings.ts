const headings = "h1, h2, h3, h4, h5, h6, .print-name";

const partLabels = [
  "billy-chart .label",
  "billy-comparison caption",
  "billy-number dt",
  "billy-picture figcaption",
  "billy-progress .label",
  "billy-table caption",
].join(", ");

const textBlocks = "h1, h2, h3, h4, h5, h6, p, li";

const partsWithMoreThanText = "a, img, svg, input, button";

const wordsOf = (target: Element) =>
  (target.textContent ?? "")
    .normalize()
    .replaceAll(/\s+/gu, " ")
    .replace(/[\s.:…]+$/u, "")
    .trim()
    .toLocaleLowerCase();

const hideRepeatedLabels = (main: Element) => {
  let heading = "";
  for (const target of main.querySelectorAll<HTMLElement>(
    `${headings}, ${partLabels}`
  )) {
    const words = wordsOf(target);
    if (target.matches(headings)) {
      heading = words;
    } else if (words !== "" && words === heading) {
      target.dataset["repeatsHeading"] = "";
    }
  }
};

const firstTextAfter = (main: Element, heading: Element) => {
  const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT, (text) =>
    text.textContent?.trim() === "" ||
    text.parentElement?.closest("style, title") !== null ||
    heading.contains(text)
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT
  );
  texts.currentNode = heading;
  return texts.nextNode()?.parentElement?.closest(textBlocks) ?? undefined;
};

const hideRepeatedTexts = (main: Element) => {
  for (const heading of main.querySelectorAll(headings)) {
    const next = firstTextAfter(main, heading);
    if (
      next !== undefined &&
      wordsOf(next) !== "" &&
      wordsOf(next) === wordsOf(heading) &&
      next.querySelector(partsWithMoreThanText) === null
    ) {
      next.setAttribute("hidden", "");
    }
  }
};

export const hideRepeatedHeadings = (main: Element) => {
  hideRepeatedLabels(main);
  hideRepeatedTexts(main);
};
