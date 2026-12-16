import { animate, inView } from "motion";

import { enterEasing } from "./springs";
import { isReduced } from "./watch";

export const splitWords = (element: HTMLElement, className: string) => {
  const words = (element.textContent ?? "").trim().split(/\s+/u);
  const pieces = words.map((word) => {
    const piece = document.createElement("span");
    piece.className = className;
    piece.textContent = word;
    return piece;
  });
  element.replaceChildren(
    ...pieces.flatMap((piece, index) => (index ? [" ", piece] : [piece]))
  );
  return pieces;
};

export const startReveals = () => {
  if (isReduced()) {
    return;
  }
  for (const element of document.querySelectorAll<HTMLElement>(
    "[data-appear]"
  )) {
    if (element.getBoundingClientRect().top < window.innerHeight) {
      continue;
    }
    element.style.opacity = "0";
    inView(
      element,
      () => {
        animate(
          element,
          {
            opacity: [0, 1],
            transform: ["translateY(14px)", "translateY(0px)"],
          },
          { duration: 0.6, ease: enterEasing }
        );
      },
      { amount: 0.2 }
    );
  }
};
