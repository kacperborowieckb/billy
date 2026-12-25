import { glideFrom, swap } from "./motion";

interface Rows {
  kind: "rows";
  rows: readonly {
    lead: string;
    name: string;
    value?: string;
    movesTo?: { lead: string; place: number };
  }[];
}

interface Choice {
  kind: "choice";
  options: readonly {
    name: string;
    note?: string;
    value: string;
    action: string;
  }[];
}

interface Facts {
  kind: "facts";
  facts: readonly { value: string; becomes?: string; label: string }[];
}

interface Bars {
  kind: "bars";
  unit: (value: number) => string;
  bars: readonly { name: string; value: number; isComing?: boolean }[];
  shown: number;
  shownNext: number;
}

export type Block = Rows | Choice | Facts | Bars;

export interface BlockView {
  element: HTMLElement;
  settle?: () => void;
  explore?: () => void;
}

const elementFrom = (markup: string) => {
  const template = document.createElement("template");
  template.innerHTML = markup;
  return template.content.firstElementChild as HTMLElement;
};

const partsOf = (element: HTMLElement, selector: string) => [
  ...element.querySelectorAll<HTMLElement>(selector),
];

const rowsView = ({ rows }: Rows): BlockView => {
  const element = elementFrom(
    `<div class="rows">${rows
      .map(
        ({ lead, name, value = "" }) =>
          `<p><span class="lead"><span>${lead}</span></span><b>${name}</b><span>${value}</span></p>`
      )
      .join("")}</div>`
  );
  const lines = partsOf(element, "p");
  return {
    element,
    settle: () => {
      const tops = lines.map((line) => line.getBoundingClientRect().top);
      for (const [index, { movesTo }] of rows.entries()) {
        if (movesTo) {
          const line = lines[index];
          const lead = line.querySelector(".lead > span") as HTMLElement;
          line.classList.add("is-new");
          lines[movesTo.place].before(line);
          swap(lead, () => {
            lead.textContent = movesTo.lead;
          });
        }
      }
      for (const [index, line] of lines.entries()) {
        glideFrom(line, 0, tops[index] - line.getBoundingClientRect().top);
      }
    },
  };
};

const choiceView = (
  { options }: Choice,
  onPick: (action: string) => void
): BlockView => {
  const element = elementFrom(
    `<div class="choice"><i class="highlight"></i>${options
      .map(
        ({ name, note = "", value }, index) =>
          `<button type="button" aria-pressed="${index === 0}"><i></i><b>${name}</b><span class="hint">${note}</span><span>${value}</span></button>`
      )
      .join("")}</div>`
  );
  const highlight = element.firstElementChild as HTMLElement;
  const buttons = partsOf(element, "button");
  for (const [index, button] of buttons.entries()) {
    button.addEventListener("click", () => {
      if (button.ariaPressed === "true") {
        return;
      }
      for (const other of buttons) {
        other.ariaPressed = String(other === button);
      }
      highlight.style.transform = `translateY(${index * 100}%)`;
      onPick(options[index].action);
    });
  }
  return { element };
};

const factsView = ({ facts }: Facts): BlockView => {
  const element = elementFrom(
    `<div class="facts">${facts
      .map(
        ({ value, label }) =>
          `<p><span class="fact"><span>${value}</span></span>${label}</p>`
      )
      .join("")}</div>`
  );
  const values = partsOf(element, ".fact > span");
  return {
    element,
    settle: () => {
      for (const [index, { becomes }] of facts.entries()) {
        if (becomes) {
          swap(values[index], () => {
            values[index].textContent = becomes;
          });
        }
      }
    },
  };
};

const barsView = ({ bars, unit, shown, shownNext }: Bars): BlockView => {
  const highest = Math.max(...bars.map(({ value }) => value));
  const element = elementFrom(
    `<div class="bars">${bars
      .map(
        ({ name, value, isComing }) =>
          `<button type="button" class="${isComing ? "is-coming" : ""}" aria-label="${name}, ${unit(value)}"><span class="amount">${unit(value)}</span><span class="room"><i style="block-size: ${Math.max(4, (value / highest) * 100)}%"></i></span>${name}</button>`
      )
      .join("")}</div>`
  );
  const buttons = partsOf(element, "button");
  const show = (index: number) => {
    for (const [other, button] of buttons.entries()) {
      button.ariaPressed = String(other === index);
    }
  };
  for (const [index, button] of buttons.entries()) {
    button.addEventListener("click", () => show(index));
  }
  show(shown);
  return {
    element,
    explore: () => show(shownNext),
    settle: () => {
      for (const button of buttons) {
        button.classList.remove("is-coming");
      }
      show(shownNext);
    },
  };
};

export const viewOf = (
  block: Block,
  onPick: (action: string) => void
): BlockView => {
  switch (block.kind) {
    case "rows": {
      return rowsView(block);
    }
    case "choice": {
      return choiceView(block, onPick);
    }
    case "facts": {
      return factsView(block);
    }
    case "bars": {
      return barsView(block);
    }
    default: {
      return block satisfies never;
    }
  }
};
