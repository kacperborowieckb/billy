const elementsThatNoPolicyStops =
  "script, link, meta, base, iframe, frame, frameset, fencedframe, object, embed";

const unwrapForm = (form: Element) => {
  const range = document.createRange();
  range.selectNodeContents(form);
  const contents = range.extractContents();
  range.selectNode(form);
  range.deleteContents();
  range.insertNode(contents);
};

const removeNamesThatHideDocumentParts = (layout: DocumentFragment) => {
  for (const form of layout.querySelectorAll("form")) {
    unwrapForm(form);
  }
  for (const image of layout.querySelectorAll("img[name]")) {
    image.removeAttribute("name");
  }
};

export const layoutOf = (markup: string) => {
  const holder = document.createElement("template");
  holder.innerHTML = markup;
  const layout = holder.content;
  for (const refused of layout.querySelectorAll(elementsThatNoPolicyStops)) {
    refused.remove();
  }
  removeNamesThatHideDocumentParts(layout);
  return layout;
};
