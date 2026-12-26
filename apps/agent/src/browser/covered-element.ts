import { isUsable } from "./browser-look.ts";
import type { BrowserElement } from "./browser-look.ts";

const mostNamed = 6;
const maxNameCharacters = 60;

const covered = "another part of the page covers this element";

const nameOf = ({ kind, name }: BrowserElement) =>
  `${kind} ${JSON.stringify(name.slice(0, maxNameCharacters))}`;

export const coveredDetailOf = (cover: readonly BrowserElement[]) => {
  const names = [
    ...new Set(
      cover
        .filter(({ name, states }) => name !== "" && isUsable(states))
        .map(nameOf)
    ),
  ];
  if (names.length === 0) {
    return `${covered}, and that part has no element with a name. It can be the background of a dialog: answer or close each dialog of the page first, such as one about cookies, and do not try this element again before`;
  }
  const isCut = names.length > mostNamed;
  const shown = isCut
    ? [...names.slice(0, mostNamed / 2), ...names.slice(-mostNamed / 2)]
    : names;
  return `${covered}. That part has: ${shown.join(", ")}${isCut ? ", and more" : ""}. Close it with one of them first, and do not try this element again before`;
};
