import type { IncomingMessage, ServerResponse } from "node:http";

import { sendJson } from "./fake-http.ts";

const getFilePath =
  /^\/telegram\/bot[^/]+\/getFile\?file_id=(?<fileId>[^&]+)$/u;
const downloadPath = /^\/telegram\/file\/bot[^/]+\/(?<fileId>[^/]+)$/u;

export const fakeTelegramFiles = () => {
  const kept = new Map<string, Buffer>();
  const keep = (fileId: string, bytes: Buffer) => {
    kept.set(fileId, bytes);
  };
  const answer = (request: IncomingMessage, response: ServerResponse) => {
    const url = request.url ?? "";
    const asked = getFilePath.exec(url)?.groups?.fileId;
    if (asked !== undefined) {
      sendJson(response, 200, { ok: true, result: { file_path: asked } });
      return true;
    }
    const downloaded = kept.get(downloadPath.exec(url)?.groups?.fileId ?? "");
    if (downloaded === undefined) {
      return false;
    }
    response.writeHead(200, { "content-type": "application/octet-stream" });
    response.end(downloaded);
    return true;
  };
  return { keep, answer };
};
