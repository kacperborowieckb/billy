export const createSegments = (group: HTMLElement) => {
  const marker = document.createElement("i");
  marker.className = "segment-marker";
  group.prepend(marker);
  let picked: HTMLElement | undefined;

  const place = () => {
    if (picked) {
      marker.style.translate = `${picked.offsetLeft}px 0`;
      marker.style.inlineSize = `${picked.offsetWidth}px`;
    }
  };
  new ResizeObserver(place).observe(group);

  return (next?: HTMLElement) => {
    const isFirst = !picked;
    picked?.classList.remove("is-picked");
    picked = next;
    picked?.classList.add("is-picked");
    marker.style.transitionProperty = isFirst ? "opacity" : "";
    group.toggleAttribute("data-has-pick", Boolean(next));
    place();
  };
};
