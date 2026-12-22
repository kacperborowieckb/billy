import { BrowserTab } from "./browser-tab.ts";
import { CdpConnection } from "./cdp-connection.ts";
import { ConnectionDroppedError } from "./connection-dropped-error.ts";
import type { Engine } from "./engine.ts";
import type { LoadedPage, ReportLine } from "./site-report.ts";
import { verdictOfPage } from "./site-verdict.ts";

const titleMaxLength = 80;

type Write = (line: ReportLine) => Promise<void>;

const secondsSince = (startedAt: number) =>
  Math.round((Date.now() - startedAt) / 100) / 10;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const visit = async (
  connection: CdpConnection,
  { engine, url }: { readonly engine: Engine; readonly url: string }
): Promise<LoadedPage> => {
  const tab = await BrowserTab.open(connection, engine.visitor);
  try {
    return await tab.load(url);
  } finally {
    if (connection.dropDetail === undefined) {
      await tab.close();
    }
  }
};

const siteLineOf = async (
  connection: CdpConnection,
  { engine, url }: { readonly engine: Engine; readonly url: string }
): Promise<ReportLine> => {
  const startedAt = Date.now();
  try {
    const page = await visit(connection, { engine, url });
    return {
      kind: "site",
      url,
      ...verdictOfPage(page),
      ...(page.status === undefined ? {} : { status: page.status }),
      title: page.title.slice(0, titleMaxLength),
      screenshot: page.screenshot,
      seconds: secondsSince(startedAt),
    };
  } catch (error) {
    return {
      kind: "site",
      url,
      result: "failed",
      reason:
        error instanceof ConnectionDroppedError
          ? `connection dropped: ${error.message}`
          : messageOf(error),
      seconds: secondsSince(startedAt),
    };
  }
};

export const runSiteList = async (
  engine: Engine,
  { sites, write }: { readonly sites: readonly string[]; readonly write: Write }
) => {
  const startedAt = Date.now();
  const connectionLine = (
    event: "opened" | "dropped" | "closed",
    detail: string
  ) =>
    write({
      kind: "connection",
      event,
      detail,
      atSeconds: secondsSince(startedAt),
    });
  const connect = async () => {
    const connection = new CdpConnection(await engine.connect());
    await connectionLine("opened", "");
    return connection;
  };

  let connection = await connect();
  for (const [index, url] of sites.entries()) {
    // oxlint-disable-next-line no-await-in-loop
    await write(await siteLineOf(connection, { engine, url }));
    if (connection.dropDetail !== undefined) {
      // oxlint-disable-next-line no-await-in-loop
      await connectionLine("dropped", connection.dropDetail);
      if (index < sites.length - 1) {
        // oxlint-disable-next-line no-await-in-loop
        connection = await connect();
      }
    }
  }
  if (connection.dropDetail === undefined) {
    connection.close();
    await connectionLine("closed", "end of the list");
  }
};
