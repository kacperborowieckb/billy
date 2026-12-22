import type { FakeMailAddress } from "./fake-gmail-inbox.ts";
import { gmailCatalogEntry } from "./gmail-profile-entry.ts";

export const fakeGmailWatchRequest = "tell me when Ana answers";

export const fakeGmailWatchLabel = "Mail from Ana";

const dayMillis = 24 * 60 * 60 * 1000;

const daysAgo = (days: number) =>
  new Date(Date.now() - days * dayMillis).toISOString().slice(0, 10);

const firstSearchedDay = () => daysAgo(2);

const firstMatchedDay = () => daysAgo(1);

export const fakeGmailWatchOf = ({ address }: FakeMailAddress) => ({
  op: "set_up",
  label: fakeGmailWatchLabel,
  when: "Ana answers",
  read: {
    connection: gmailCatalogEntry.catalogId,
    tool: "search_threads",
    arguments: {
      query: `from:${address} after:${firstSearchedDay().replaceAll("-", "/")}`,
      pageSize: 50,
    },
  },
  script: `
async function run(api) {
  const { data } = api.readResult;
  if (!data) { throw new Error("unexpected shape"); }
  const messages = (data.threads ?? []).flatMap((thread) => thread.messages);
  return {
    values: messages
      .filter(({ sender, date }) => sender.toLowerCase() === ${JSON.stringify(address)} && date >= "${firstMatchedDay()}")
      .map(({ id, subject }) => ({ key: id, values: { subject } })),
  };
}`,
});
