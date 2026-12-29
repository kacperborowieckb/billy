interface Point {
  readonly x: number;
  readonly y: number;
}

interface Placement extends Point {
  readonly scale: number;
}

const readingScale = 1;
const largestScale = 2.5;
const doubleTapMillis = 300;
const doubleTapReach = 30;
const wheelSpeed = 0.0015;

const distanceOf = (first: Point, second: Point) =>
  Math.hypot(first.x - second.x, first.y - second.y);

const middleOf = (first: Point, second: Point): Point => ({
  x: (first.x + second.x) / 2,
  y: (first.y + second.y) / 2,
});

const limited = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, value));

const placedWithin = (start: number, length: number, room: number) =>
  length <= room ? (room - length) / 2 : limited(start, room - length, 0);

export const letPictureZoom = (
  stage: HTMLElement,
  picture: HTMLImageElement
) => {
  const pointers = new Map<number, Point>();
  let placement: Placement = { x: 0, y: 0, scale: 0 };
  let isFitted = true;
  let lastTap: (Point & { readonly at: number }) | undefined;
  let hasMoved = false;

  const fittingScale = () =>
    Math.min(
      stage.clientWidth / picture.naturalWidth,
      stage.clientHeight / picture.naturalHeight
    );

  const place = ({ x, y, scale }: Placement) => {
    const least = fittingScale();
    const allowed = limited(scale, least, Math.max(least, largestScale));
    isFitted = allowed === least;
    placement = {
      scale: allowed,
      x: placedWithin(x, picture.naturalWidth * allowed, stage.clientWidth),
      y: placedWithin(y, picture.naturalHeight * allowed, stage.clientHeight),
    };
    picture.style.transform = `translate(${placement.x}px, ${placement.y}px) scale(${placement.scale})`;
  };

  const scaleAround = (point: Point, scale: number, to: Point = point) => {
    const least = fittingScale();
    const allowed = limited(scale, least, Math.max(least, largestScale));
    const ratio = allowed / placement.scale;
    place({
      scale: allowed,
      x: to.x - (point.x - placement.x) * ratio,
      y: to.y - (point.y - placement.y) * ratio,
    });
  };

  const keepPlacement = () => {
    if (picture.naturalWidth > 0) {
      place(isFitted ? { x: 0, y: 0, scale: fittingScale() } : placement);
    }
  };

  const pointOf = ({ clientX, clientY }: MouseEvent): Point => {
    const { left, top } = stage.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };

  const otherPointer = (pointerId: number) =>
    [...pointers].find(([id]) => id !== pointerId)?.[1];

  const move = (event: PointerEvent) => {
    const before = pointers.get(event.pointerId);
    if (before === undefined || picture.hidden) {
      return;
    }
    const now = pointOf(event);
    const other = otherPointer(event.pointerId);
    pointers.set(event.pointerId, now);
    hasMoved ||=
      lastTap === undefined || distanceOf(lastTap, now) > doubleTapReach;
    if (other === undefined) {
      place({
        ...placement,
        x: placement.x + now.x - before.x,
        y: placement.y + now.y - before.y,
      });
      return;
    }
    scaleAround(
      middleOf(before, other),
      (placement.scale * distanceOf(now, other)) /
        Math.max(1, distanceOf(before, other)),
      middleOf(now, other)
    );
  };

  const press = (event: PointerEvent) => {
    const point = pointOf(event);
    const isSecondTap =
      pointers.size === 0 &&
      !hasMoved &&
      lastTap !== undefined &&
      event.timeStamp - lastTap.at < doubleTapMillis &&
      distanceOf(lastTap, point) < doubleTapReach;
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, point);
    hasMoved = pointers.size > 1;
    lastTap = isSecondTap ? undefined : { ...point, at: event.timeStamp };
    if (isSecondTap && !picture.hidden) {
      scaleAround(point, isFitted ? readingScale : fittingScale());
    }
  };

  const release = ({ pointerId }: PointerEvent) => {
    pointers.delete(pointerId);
  };

  stage.addEventListener("pointerdown", press);
  stage.addEventListener("pointermove", move);
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
  stage.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      if (!picture.hidden) {
        scaleAround(
          pointOf(event),
          placement.scale * Math.exp(-event.deltaY * wheelSpeed)
        );
      }
    },
    { passive: false }
  );
  new ResizeObserver(keepPlacement).observe(stage);

  return { keepPlacement };
};
