type Attributes = Readonly<Record<string, string | number | undefined>>;

const applyAttributes = (element: Element, attributes: Attributes) => {
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined) {
      element.setAttribute(name, String(value));
    }
  }
};

export const element = <Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  attributes: Attributes = {},
  children: readonly (Node | string)[] = []
) => {
  const made = document.createElement(tag);
  applyAttributes(made, attributes);
  made.append(...children);
  return made;
};

export const drawingElement = (
  tag: keyof SVGElementTagNameMap,
  attributes: Attributes = {},
  children: readonly Node[] = []
) => {
  const made = document.createElementNS("http://www.w3.org/2000/svg", tag);
  applyAttributes(made, attributes);
  made.append(...children);
  return made;
};
