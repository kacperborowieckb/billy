import { nameOfPart, reportPart } from "../drawing-context.ts";
import { element } from "../element.ts";
import type { DrawPart } from "./draw-part.ts";

const stepOfKey: Readonly<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
};

export const drawTabs: DrawPart = (context, part, fillNodes) => {
  const label = nameOfPart(context, part);
  fillNodes(context, part);
  const panels = [...part.querySelectorAll(":scope > billy-tab")];
  if (panels.length === 0) {
    reportPart(context, part, "wrong_type");
    return;
  }
  const chosen = context.memory.remember(`tabs ${label}`, 0);
  const buttons = panels.map((panel, index) => {
    const name = panel.getAttribute("label") ?? "";
    const panelId = `${chosen.key} panel ${index}`.replaceAll(/\s+/gu, "-");
    const buttonId = `${chosen.key} tab ${index}`.replaceAll(/\s+/gu, "-");
    panel.id = panelId;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", buttonId);
    panel.setAttribute("tabindex", "0");
    panel.prepend(element("p", { class: "print-name" }, [name]));
    return element(
      "button",
      { "aria-controls": panelId, id: buttonId, role: "tab", type: "button" },
      [name]
    );
  });
  const show = (choice: number) => {
    const selected = Math.min(choice, panels.length - 1);
    for (const [index, panel] of panels.entries()) {
      panel.toggleAttribute("hidden", index !== selected);
      buttons[index]?.setAttribute("aria-selected", String(index === selected));
      buttons[index]?.setAttribute("tabindex", index === selected ? "0" : "-1");
    }
  };
  const choose = (choice: number) => {
    chosen.set(choice);
    show(choice);
  };
  for (const [index, button] of buttons.entries()) {
    button.addEventListener("click", () => choose(index));
    button.addEventListener("keydown", ({ key }) => {
      const step = stepOfKey[key];
      if (step !== undefined) {
        const next = (index + step + buttons.length) % buttons.length;
        choose(next);
        buttons[next]?.focus();
      }
    });
  }
  part.prepend(
    element("div", { "aria-label": label, role: "tablist" }, buttons)
  );
  show(chosen.get());
};
