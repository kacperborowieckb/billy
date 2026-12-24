import { env } from "cloudflare:test";

import { sqlIn } from "./routine-flow.ts";

export const objectKeysOf = async (ownerId: string) => {
  const { objects } = await env.FILES.list({
    prefix: `owners/${ownerId}/files/`,
  });
  return objects.map(({ key }) => key);
};

export const copiesOf = (ownerId: string) =>
  sqlIn<{
    file_id: string;
    kind: string;
    media_type: string;
    name: string;
    origin: string;
    trust_level: string;
    page_id: string;
    version: number;
    purpose: string;
  }>(
    ownerId,
    "SELECT files.*, link.page_id, link.purpose FROM files JOIN billy_page_files link ON link.file_id = files.file_id WHERE link.purpose NOT IN ('card', 'not_shown') ORDER BY files.rowid"
  );

export const textOfCopy = async (ownerId: string, fileId: string) => {
  const keys = await objectKeysOf(ownerId);
  const object = await env.FILES.get(
    keys.find((key) => key.includes(fileId)) ?? ""
  );
  return object?.text();
};
