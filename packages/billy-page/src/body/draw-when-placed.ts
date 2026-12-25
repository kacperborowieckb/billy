interface PlacedDrawing {
  readonly draw: () => void;
  drawnWidth: number;
}

const placeAttribute = "data-drawn-in-place";

const drawings = new WeakMap<Element, PlacedDrawing>();

const drawInPlace = (place: Element) => {
  const drawing = drawings.get(place);
  const width = place.clientWidth;
  if (drawing !== undefined && width > 0 && width !== drawing.drawnWidth) {
    drawing.drawnWidth = width;
    drawing.draw();
  }
};

const widths = new ResizeObserver((changes) => {
  for (const { target } of changes) {
    drawInPlace(target);
  }
});

export const drawWhenPlaced = (place: Element, draw: () => void) => {
  place.setAttribute(placeAttribute, "");
  drawings.set(place, { draw, drawnWidth: 0 });
  widths.observe(place);
};

export const drawPlaced = (parent: Element) => {
  for (const place of parent.querySelectorAll(`[${placeAttribute}]`)) {
    drawInPlace(place);
  }
};

export const forgetPlaces = () => widths.disconnect();
