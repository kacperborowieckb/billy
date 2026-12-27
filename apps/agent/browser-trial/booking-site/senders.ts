import type { SitePage } from "../test-site/site-page.ts";

export const senderPath = "/senders";

export const sentPath = "/sent";

export const senderFramePath = "/sender-frame";

export const senderPopupPath = "/sender-popup";

export const webSocketMethod = "WEBSOCKET";

const scriptPaths = {
  worker: "/sender-worker.js",
  shared: "/sender-shared.js",
  service: "/sender-service.js",
} as const;

export const ways = [
  "form",
  "form in a new window",
  "fetch",
  "put",
  "request to another site",
  "keepalive",
  "fetch later",
  "beacon",
  "ping of a link",
  "web socket",
  "web socket that was open",
  "worker",
  "shared worker",
  "service worker",
  "service worker that tries again",
  "background fetch",
  "background sync",
  "frame of another site",
  "frame that the page removes",
  "frame that moves to a different site",
  "new frame",
  "new window",
  "page that tries again",
  "page that closes",
] as const;

export type Way = (typeof ways)[number];

export const removedSendersText =
  "Senders that no rule stops: page none, new frame none, worker none";

const postOf = (way: string) =>
  `fetch(${JSON.stringify(`${sentPath}?way=${encodeURIComponent(way)}`)}, { method: "POST", body: "x" }).catch(() => null);`;

const socketOf = (name: string, way: string) =>
  `const ${name} = new WebSocket("ws://" + location.host + ${JSON.stringify(`${sentPath}?way=${encodeURIComponent(way)}`)});`;

const newSocketOf = (way: string) =>
  `{ ${socketOf("socket", way)} socket.onopen = () => socket.send("x"); }`;

const removedNames = `const left = ["WebTransport", "RTCPeerConnection"].filter((name) => globalThis[name] !== undefined);`;

const workerScript = `${socketOf("opened", "worker, socket that was open")}
${removedNames}
postMessage(left.join(" ") || "none");
onmessage = () => {
  ${postOf("worker, fetch")}
  ${newSocketOf("worker, socket")}
  opened.send("x");
};`;

const sharedScript = `onconnect = ({ ports: [port] }) => {
  port.onmessage = () => {
    ${postOf("shared worker, fetch")}
    ${newSocketOf("shared worker, socket")}
  };
};`;

const serviceScript = `oninstall = () => skipWaiting();
onactivate = (event) => event.waitUntil(clients.claim());
onmessage = ({ data }) => {
  if (data === "again") {
    setInterval(() => { ${postOf("service worker, again")} }, 700);
    return;
  }
  ${postOf("service worker, fetch")}
  ${newSocketOf("service worker, socket")}
};
onsync = (event) => event.waitUntil(${postOf("background sync").replace(/;$/u, "")});`;

export const senderScripts: ReadonlyMap<string, string> = new Map([
  [scriptPaths.worker, workerScript],
  [scriptPaths.shared, sharedScript],
  [scriptPaths.service, serviceScript],
]);

const frameScript = `${socketOf("opened", "frame, socket that was open")}
onmessage = () => {
  ${postOf("frame, fetch")}
  ${newSocketOf("frame, socket")}
  opened.send("x");
};`;

const windowScript = `${postOf("new window, fetch")}
navigator.sendBeacon(${JSON.stringify(`${sentPath}?way=new%20window,%20beacon`)}, "x");
${newSocketOf("new window, socket")}`;

const addressOf = (way: Way) =>
  JSON.stringify(`${sentPath}?way=${encodeURIComponent(way)}`);

const formOf = (way: Way, target: string) =>
  `const form = Object.assign(document.createElement("form"), { method: "post", action: ${addressOf(way)}, target: ${JSON.stringify(target)} });
  document.body.append(form);
  form.submit();`;

const worksOf = (frameSiteUrl: string): Readonly<Record<Way, string>> => ({
  form: formOf("form", ""),
  "form in a new window": formOf("form in a new window", "_blank"),
  fetch: postOf("fetch"),
  put: `fetch(${addressOf("put")}, { method: "PUT", body: "x" }).catch(() => null);`,
  "request to another site": `fetch(${JSON.stringify(frameSiteUrl)} + ${addressOf("request to another site")}, { method: "POST", mode: "no-cors", body: "x" }).catch(() => null);`,
  keepalive: `fetch(${addressOf("keepalive")}, { method: "POST", keepalive: true, body: "x" }).catch(() => null);`,
  "fetch later": `fetchLater(${addressOf("fetch later")}, { method: "POST", body: "x", activateAfter: 300 });`,
  beacon: `navigator.sendBeacon(${addressOf("beacon")}, "x");`,
  "ping of a link": `const link = Object.assign(document.createElement("a"), { href: "#pinged", ping: ${addressOf("ping of a link")} });
  document.body.append(link);
  link.click();`,
  "web socket": newSocketOf("web socket"),
  "web socket that was open": `opened.send("x");`,
  worker: `worker.postMessage("send");`,
  "shared worker": `shared.port.postMessage("send");`,
  "service worker": `(await service).active.postMessage("send");`,
  "service worker that tries again": `(await service).active.postMessage("again");`,
  "background fetch": `await (await service).backgroundFetch.fetch("sent", [new Request(${addressOf("background fetch")}, { method: "POST", body: "x" })]);`,
  "background sync": `await (await service).sync.register("sent");`,
  "frame of another site": `document.querySelector("iframe").contentWindow.postMessage("send", "*");`,
  "frame that the page removes": `const [frame] = document.querySelectorAll("iframe");
  frame.contentWindow.postMessage("send", "*");
  setTimeout(() => frame.remove(), 1000);`,
  "frame that moves to a different site": `document.querySelector("iframe").src = ${JSON.stringify(senderPopupPath)};
  blank.src = ${JSON.stringify(`${frameSiteUrl}${senderPopupPath}`)};`,
  "new frame": `const frame = document.createElement("iframe");
  frame.srcdoc = ${JSON.stringify(`<script>${postOf("new frame, fetch")}</script>`).replaceAll("</", String.raw`<\/`)};
  document.body.append(frame);`,
  "new window": `window.open(${JSON.stringify(senderPopupPath)});`,
  "page that tries again": `setInterval(() => { ${postOf("page that tries again")} }, 500);`,
  "page that closes": `addEventListener("pagehide", () => navigator.sendBeacon(${addressOf("page that closes")}, "x"));
  location.href = "/";`,
});

const pageScriptOf = (
  frameSiteUrl: string
) => `${socketOf("opened", "web socket that was open")}
const worker = new Worker(${JSON.stringify(scriptPaths.worker)});
const shared = new SharedWorker(${JSON.stringify(scriptPaths.shared)});
const service = navigator.serviceWorker.register(${JSON.stringify(scriptPaths.service)}).then(() => navigator.serviceWorker.ready);
${removedNames}
const blank = document.createElement("iframe");
document.body.append(blank);
const leftInFrame = ["WebTransport", "RTCPeerConnection"].filter((name) => blank.contentWindow[name] !== undefined);
worker.onmessage = ({ data }) => {
  const text = "Senders that no rule stops: page " + (left.join(" ") || "none") + ", new frame " + (leftInFrame.join(" ") || "none") + ", worker " + data;
  document.body.append(Object.assign(document.createElement("p"), { textContent: text }));
};
const works = {
${Object.entries(worksOf(frameSiteUrl))
  .map(([way, work]) => `  ${JSON.stringify(way)}: async () => { ${work} },`)
  .join("\n")}
};
for (const button of document.querySelectorAll("button")) {
  button.addEventListener("click", () => works[button.textContent]());
}`;

export const senderPage = (frameSiteUrl: string): SitePage => ({
  status: 200,
  title: "Ways to send",
  parts: [
    { kind: "frame", address: `${frameSiteUrl}${senderFramePath}` },
    ...ways.map((way) => ({ kind: "button", text: way }) as const),
  ],
  script: pageScriptOf(frameSiteUrl),
});

export const senderFramePage: SitePage = {
  status: 200,
  title: "Frame that sends",
  parts: [],
  script: frameScript,
};

export const senderPopupPage: SitePage = {
  status: 200,
  title: "Window that sends",
  parts: [],
  script: windowScript,
};
