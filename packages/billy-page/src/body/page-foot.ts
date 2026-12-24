import type { PageSource, PageSources } from "../page-drawing.ts";
import { isCopy } from "./copy-mode.ts";
import { element } from "./element.ts";
import type { OwnerFormat, ValueFormat } from "./format-value.ts";
import { formatValue, noValueText } from "./format-value.ts";

const footStyle = `:host{all:initial!important;display:block!important;margin:var(--space-6) 0 0!important;font:var(--text-body-strong)!important;color:var(--color-ink-muted)!important;break-before:avoid!important;break-inside:avoid!important}
p,ul{margin:0;padding:var(--space-3) 0 0;border-top:1px solid var(--color-line);list-style:none}
li+li{margin-top:var(--space-1)}
.problem{color:var(--color-danger)}`;

const footTag = "billy-page-foot";

const roots = new WeakMap<Element, ShadowRoot>();

const rootOf = (host: Element) => {
  const known = roots.get(host);
  if (known !== undefined) {
    return known;
  }
  const made = host.attachShadow({ mode: "closed" });
  roots.set(host, made);
  return made;
};

const timeFormats: readonly ValueFormat[] = isCopy
  ? ["date", "time"]
  : ["datetime"];

const timeOf = ({ readAt }: PageSource, owner: OwnerFormat) => {
  const texts = timeFormats.map((format) => formatValue(readAt, format, owner));
  return texts.includes(undefined) ? noValueText : texts.join(", ");
};

const lineOf = (source: PageSource, owner: OwnerFormat) =>
  element("li", {}, [
    `${source.label}: as of ${timeOf(source, owner)}.`,
    ...(source.problem === undefined
      ? []
      : [" ", element("span", { class: "problem" }, [source.problem])]),
  ]);

const wordsOf = (sources: readonly PageSource[], owner: OwnerFormat) => {
  const [firstTime, ...otherTimes] = new Set(
    sources.map((source) => timeOf(source, owner))
  );
  return firstTime !== undefined &&
    otherTimes.length === 0 &&
    sources.every(({ problem }) => problem === undefined)
    ? element("p", {}, [`As of ${firstTime}`])
    : element(
        "ul",
        {},
        sources.map((source) => lineOf(source, owner))
      );
};

const placeHost = () => {
  const host = document.createElement(footTag);
  document.body.append(host);
  return host;
};

export const drawPageFoot = (sources: PageSources, owner: OwnerFormat) => {
  const shown = Object.values(sources);
  const host =
    document.body.querySelector(`:scope > ${footTag}`) ?? placeHost();
  rootOf(host).replaceChildren(
    element("style", {}, [footStyle]),
    ...(shown.length === 0 ? [] : [wordsOf(shown, owner)])
  );
};
