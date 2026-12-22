import type {
  SiteButton,
  SiteField,
  SiteForm,
  SiteLink,
  SitePage,
  SitePart,
  SiteSelect,
  SiteText,
} from "./site-page.ts";
import { testSitePageOf, testSitePath } from "./test-site.ts";

const visitedCookie = "visited=yes";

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
  return `<button type="button" ${attributes.join(" ")}>${textOf(button)}</button>`;
};

const fieldOf = ({ label, name, type, autocomplete }: SiteField) =>
  `<p><label for="${name}">${escaped(label)}</label> <input id="${name}" name="${name}" type="${type}"${autocomplete === undefined ? "" : ` autocomplete="${autocomplete}"`}></p>`;

const selectOf = ({ label, name, options }: SiteSelect) =>
  `<p><label for="${name}">${escaped(label)}</label> <select id="${name}" name="${name}">${options
    .map(
      ({ text, disabled }) =>
        `<option${disabled === true ? " disabled" : ""}>${escaped(text)}</option>`
    )
    .join("")}</select></p>`;

const formOf = ({ action, controls, submit }: SiteForm) =>
  `<form action="${escaped(action)}">${controls
    .map((control) =>
      control.kind === "field" ? fieldOf(control) : selectOf(control)
    )
    .join("")}<button>${escaped(submit)}</button></form>`;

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

const documentOf = ({ title, parts }: SitePage) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escaped(title)}</title></head><body>${parts.map(partOf).join("")}</body></html>`;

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
