import type {
  SiteButton,
  SiteControl,
  SiteField,
  SiteForm,
  SiteLink,
  SitePage,
  SitePart,
  SiteSelect,
  SiteText,
  SiteUpload,
} from "./site-page.ts";
import {
  laterTextAfterMillis,
  testSitePageOf,
  testSitePath,
} from "./test-site.ts";

const visitedCookie = "visited=yes";

const coveredButtonStyle =
  'button{position:relative}button::after{content:"";position:absolute;inset:0}';

const escaped = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");

const textOf = ({ text, crossedOut }: Pick<SiteText, "text" | "crossedOut">) =>
  crossedOut === true ? `<s>${escaped(text)}</s>` : escaped(text);

const linkOf = (link: SiteLink) =>
  `<p><a href="${escaped(link.href)}"${link.newWindow === true ? ' target="_blank"' : ""}>${textOf(link)}</a></p>`;

const buttonOf = (button: SiteButton) => {
  const attributes = [
    ...(button.disabled === true ? ["disabled"] : []),
    ...(button.selected === true ? ['aria-pressed="true"'] : []),
    ...(button.href === undefined
      ? []
      : [`onclick="location.href='${escaped(button.href)}'"`]),
  ];
  const later =
    button.laterText === undefined
      ? ""
      : `<script>{
  const button = document.currentScript.previousElementSibling;
  setTimeout(() => { button.textContent = ${JSON.stringify(button.laterText)}; }, ${laterTextAfterMillis});
}</script>`;
  return `<button type="button" ${attributes.join(" ")}>${textOf(button)}</button>${later}`;
};

const labelOf = (name: string, label: string) =>
  `<label for="${name}">${escaped(label)}</label>`;

const suggestionOf = (suggestion: string | undefined) =>
  suggestion === undefined
    ? ""
    : `<p hidden>${escaped(suggestion)}</p><script>{
  const shown = document.currentScript.previousElementSibling;
  document.currentScript.parentElement.addEventListener("keyup", () => { shown.hidden = false; });
}</script>`;

const fieldOf = ({
  label,
  name,
  type,
  autocomplete,
  value,
  suggestion,
}: SiteField) =>
  `<p>${label === undefined ? "" : labelOf(name, label)} <input id="${name}" name="${name}" type="${type}"${autocomplete === undefined ? "" : ` autocomplete="${autocomplete}"`}${value === undefined ? "" : ` value="${escaped(value)}"`}></p>${suggestionOf(suggestion)}`;

const uploadOf = ({ label, name }: SiteUpload) =>
  `<p>${labelOf(name, label)} <input id="${name}" name="${name}" type="file"></p>`;

const selectOf = ({ label, name, options }: SiteSelect) =>
  `<p>${labelOf(name, label)} <select id="${name}" name="${name}">${options
    .map(
      ({ text, disabled }) =>
        `<option${disabled === true ? " disabled" : ""}>${escaped(text)}</option>`
    )
    .join("")}</select></p>`;

const controlOf = (control: SiteControl) => {
  switch (control.kind) {
    case "field": {
      return fieldOf(control);
    }
    case "select": {
      return selectOf(control);
    }
    case "upload": {
      return uploadOf(control);
    }
    default: {
      return control satisfies never;
    }
  }
};

const formOf = ({ action, controls, submit }: SiteForm) =>
  `<form action="${escaped(action)}">${controls.map(controlOf).join("")}<button>${escaped(submit)}</button></form>`;

const partOf = (part: SitePart) => {
  switch (part.kind) {
    case "text": {
      return `<p${part.hidden === true ? ' style="opacity:0"' : ""}>${textOf(part)}</p>`;
    }
    case "link": {
      return linkOf(part);
    }
    case "button": {
      return buttonOf(part);
    }
    case "form": {
      return formOf(part);
    }
    default: {
      return part satisfies never;
    }
  }
};

const bodyOf = ({ parts }: SitePage) => parts.map(partOf).join("");

const laterScriptOf = ({ later }: SitePage) => {
  if (later === undefined) {
    return "";
  }
  const change =
    "parts" in later
      ? `document.title = ${JSON.stringify(later.title)}; document.body.innerHTML = ${JSON.stringify(bodyOf(later))};`
      : `location.href = ${JSON.stringify(later.redirectTo)};`;
  return `<script>setTimeout(() => { ${change} }, ${laterTextAfterMillis});</script>`;
};

const documentOf = (page: SitePage) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escaped(page.title)}</title><style>${coveredButtonStyle}</style></head><body>${bodyOf(page)}${laterScriptOf(page)}</body></html>`;

export const testSiteResponse = (request: Request) => {
  const page = testSitePageOf({
    url: request.url,
    visitedBefore:
      request.headers.get("cookie")?.includes(visitedCookie) === true,
  });
  return new Response(documentOf(page), {
    status: page.status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": `${visitedCookie}; Path=${testSitePath}`,
      ...(page.redirectTo === undefined ? {} : { location: page.redirectTo }),
    },
  });
};

export const isTestSiteRequest = (request: Request) => {
  const { pathname } = new URL(request.url);
  return (
    request.method === "GET" &&
    (pathname === testSitePath || pathname.startsWith(`${testSitePath}/`))
  );
};
