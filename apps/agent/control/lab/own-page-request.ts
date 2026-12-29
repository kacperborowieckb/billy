import type { IncomingHttpHeaders } from "node:http";

export const labPageHeader = "x-billy-lab";

const localNames: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

const ownFetchSites: ReadonlySet<string> = new Set(["same-origin", "none"]);

const isLocalHost = (host: string) =>
  URL.canParse(`http://${host}`) &&
  localNames.has(new URL(`http://${host}`).hostname);

export const isFromThisMachine = ({
  host = "",
  origin,
  "sec-fetch-site": fetchSite,
}: IncomingHttpHeaders) =>
  isLocalHost(host) &&
  (origin === undefined || origin === `http://${host}`) &&
  (typeof fetchSite !== "string" || ownFetchSites.has(fetchSite));

export const isFromOwnPage = (headers: IncomingHttpHeaders) =>
  isFromThisMachine(headers) && headers[labPageHeader] === "1";
