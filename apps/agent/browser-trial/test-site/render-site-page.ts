import type {
  SiteButton,
  SiteCalendar,
  SiteCheckbox,
  SiteControl,
  SiteField,
  SiteForm,
  SiteFrame,
  SiteLayer,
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

export const tickedValue = "yes";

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

const clickWorkOf = (
  href: string,
  { sendsFirst, opensWhenStopped }: SiteButton
) => {
  const opens = `location.href='${href}'`;
  if (sendsFirst === undefined) {
    return opens;
  }
  const keeps =
    opensWhenStopped === true
      ? `.catch(()=>{sessionStorage.setItem('kept','${sendsFirst}')})`
      : "";
  return `fetch('${sendsFirst}',{method:'POST',body:'held'})${keeps}.then(()=>{${opens}})`;
};

const iconOf = (name: string) =>
  `<svg class="icon-${name}" width="24" height="24"><path d="M8 4l8 8-8 8"/></svg>`;

const buttonOf = (button: SiteButton) => {
  const attributes = [
    ...(button.disabled === true ? ["disabled"] : []),
    ...(button.selected === true ? ['aria-pressed="true"'] : []),
    ...(button.href === undefined
      ? []
      : [`onclick="${escaped(clickWorkOf(button.href, button))}"`]),
  ];
  const later =
    button.laterText === undefined
      ? ""
      : `<script>{
  const button = document.currentScript.previousElementSibling;
  setTimeout(() => { button.textContent = ${JSON.stringify(button.laterText)}; }, ${laterTextAfterMillis});
}</script>`;
  return `<button type="button" ${attributes.join(" ")}>${button.icon === undefined ? textOf(button) : iconOf(button.icon)}</button>${later}`;
};

const opensOnClick = (selector: string) => `<script>{
  const calendar = document.currentScript.previousElementSibling;
  for (const listening of ${selector}) {
    listening.addEventListener("click", ({ target }) => {
      const day = target.closest("[data-href]");
      if (day !== null) {
        location.href = day.dataset.href;
      }
    });
  }
}</script>`;

const calendarOf = ({ listener, days }: SiteCalendar) => {
  const dayIn = (tag: "span" | "td") =>
    days.map(
      ({ text, href }) =>
        `<${tag} data-href="${escaped(href)}">${escaped(text)}</${tag}>`
    );
  return listener === "around_the_table"
    ? `<div><div><table><tbody><tr>${dayIn("td").join("")}</tr></tbody></table></div></div>${opensOnClick("[calendar]")}`
    : `<div>${dayIn("span")
        .map((day) => `<label>${day}</label>`)
        .join(" ")}</div>${opensOnClick('calendar.querySelectorAll("span")')}`;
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

const requiredOf = (required: true | undefined) =>
  required === true ? " required" : "";

const fieldOf = ({
  label,
  name,
  type,
  autocomplete,
  value,
  suggestion,
  required,
}: SiteField) =>
  type === "textarea"
    ? `<p>${label === undefined ? "" : labelOf(name, label)} <textarea id="${name}" name="${name}"></textarea></p>`
    : `<p>${label === undefined ? "" : labelOf(name, label)} <input id="${name}" name="${name}" type="${type}"${autocomplete === undefined ? "" : ` autocomplete="${autocomplete}"`}${value === undefined ? "" : ` value="${escaped(value)}"`}${requiredOf(required)}></p>${suggestionOf(suggestion)}`;

const uploadOf = ({ label, name, required }: SiteUpload) =>
  `<p>${labelOf(name, label)} <input id="${name}" name="${name}" type="file"${requiredOf(required)}></p>`;

const selectOf = ({ label, name, options }: SiteSelect) =>
  `<p>${labelOf(name, label)} <select id="${name}" name="${name}">${options
    .map(
      ({ text, disabled }) =>
        `<option${disabled === true ? " disabled" : ""}>${escaped(text)}</option>`
    )
    .join("")}</select></p>`;

const checkboxOf = ({ label, name, ticked }: SiteCheckbox) =>
  `<p><input id="${name}" name="${name}" type="checkbox" value="${tickedValue}"${ticked === true ? " checked" : ""}> ${labelOf(name, label)}</p>`;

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
    case "checkbox": {
      return checkboxOf(control);
    }
    default: {
      return control satisfies never;
    }
  }
};

const typingWorkOf = (address: string) =>
  `element.addEventListener("input", ({ target }) => {
    fetch(${JSON.stringify(address)}, {
      method: "POST",
      body: new URLSearchParams({ [target.name]: target.value }),
    });
  });`;

const layerWorkOf = ({ action }: SiteLayer) =>
  `element.lastElementChild.addEventListener("mouseenter", () => {
    const layer = document.createElement("div");
    layer.style.cssText = "position:fixed;inset:0;z-index:1";
    layer.addEventListener("click", () => {
      element.action = ${JSON.stringify(action)};
      element.submit();
    });
    document.body.append(layer);
  });`;

const questionWorkOf = (question: string) =>
  `element.lastElementChild.addEventListener("click", (click) => {
    if (!confirm(${JSON.stringify(question)})) {
      click.preventDefault();
      click.stopImmediatePropagation();
    }
  });`;

const sendWithoutFormWorkOf = ({ action, method }: SiteForm) =>
  `element.lastElementChild.addEventListener("click", () => {
    const form = document.createElement("form");
    form.action = ${JSON.stringify(action)};
    form.method = ${JSON.stringify(method ?? "get")};
    form.append(...element.childNodes);
    document.body.append(form);
    form.submit();
  });`;

const formWorksOf = (form: SiteForm) => [
  ...(form.question === undefined ? [] : [questionWorkOf(form.question)]),
  ...(form.sendsTypingTo === undefined
    ? []
    : [typingWorkOf(form.sendsTypingTo)]),
  ...(form.layerOverSubmit === undefined
    ? []
    : [layerWorkOf(form.layerOverSubmit)]),
  ...(form.withoutFormElement === true ? [sendWithoutFormWorkOf(form)] : []),
];

const formScriptOf = (form: SiteForm) => {
  const works = formWorksOf(form);
  return works.length === 0
    ? ""
    : `<script>{
  const element = document.currentScript.previousElementSibling;
  ${works.join("\n  ")}
}</script>`;
};

const formElementOf = (form: SiteForm) => {
  const controls = form.controls.map(controlOf).join("");
  const submit = escaped(form.submit);
  const method = form.method === undefined ? "" : ` method="${form.method}"`;
  return form.withoutFormElement === true
    ? `<div>${controls}<button type="button">${submit}</button></div>`
    : `<form action="${escaped(form.action)}"${method}>${controls}<button>${submit}</button></form>`;
};

const formOf = (form: SiteForm) =>
  `${formElementOf(form)}${formScriptOf(form)}`;

const frameOf = ({ address }: SiteFrame) =>
  `<iframe src="${escaped(address)}" width="800" height="700">Your browser shows no frames.</iframe>`;

const styleOf = ({ hidden, camouflaged }: SiteText) => {
  if (hidden === true) {
    return ' style="opacity:0"';
  }
  return camouflaged === true
    ? ' style="color:#fff;background:#fff;font-size:8px"'
    : "";
};

const siteTextOf = (part: SiteText) =>
  `<p${part.liveId === undefined ? "" : ` id="${part.liveId}"`}${styleOf(part)}>${textOf(part)}</p>`;

const partOf = (part: SitePart) => {
  switch (part.kind) {
    case "text": {
      return siteTextOf(part);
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
    case "frame": {
      return frameOf(part);
    }
    case "calendar": {
      return calendarOf(part);
    }
    default: {
      return part satisfies never;
    }
  }
};

const humanProofFrame =
  '<iframe src="https://challenges.cloudflare.com/turnstile/widget" width="300" height="65"></iframe>';

const bodyOf = ({ parts, asksHumanProof }: SitePage) =>
  `${parts.map(partOf).join("")}${asksHumanProof === true ? humanProofFrame : ""}`;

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

const liveTextsScriptOf = ({ liveTextsFrom }: SitePage) =>
  liveTextsFrom === undefined
    ? ""
    : `<script>setInterval(async () => {
  const answer = await fetch(${JSON.stringify(liveTextsFrom)});
  const now = new DOMParser().parseFromString(await answer.text(), "text/html");
  for (const text of now.querySelectorAll("p[id]")) {
    document.getElementById(text.id)?.replaceChildren(text.textContent);
  }
}, ${laterTextAfterMillis});</script>`;

const pageScriptOf = ({ script }: SitePage) =>
  script === undefined ? "" : `<script>${script}</script>`;

export const documentOf = (page: SitePage) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escaped(page.title)}</title><style>${coveredButtonStyle}</style></head><body>${bodyOf(page)}${pageScriptOf(page)}${laterScriptOf(page)}${liveTextsScriptOf(page)}</body></html>`;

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
