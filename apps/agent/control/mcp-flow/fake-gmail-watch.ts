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
      .map(({ id, sender, subject }) => ({ key: id, values: { sender, subject: subject || "no subject" } })),
  };
}`,
});

export const fakeGmailNewMailWatchRequest = "tell me about each new mail";

const newMailWatchOf = (query: string, script: string) => ({
  op: "set_up",
  label: "New mail",
  when: "a new mail comes",
  read: {
    connection: gmailCatalogEntry.catalogId,
    tool: "search_threads",
    arguments: { query, pageSize: 50 },
  },
  script,
});

export const fakeGmailNewMailWatch = newMailWatchOf(
  "-from:me newer_than:4d",
  `
async function run(api) {
  const { data } = api.readResult;
  if (!data) { throw new Error("unexpected shape"); }
  const firstDay = new Date(Date.parse(api.today) - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const messages = (data.threads ?? []).flatMap((thread) => thread.messages);
  return {
    values: messages
      .filter(({ labelIds = [], date }) => !labelIds.includes("SENT") && !labelIds.includes("DRAFT") && date >= firstDay)
      .map(({ id, sender, addressDisplayNames = [], subject }) => ({
        key: id,
        values: {
          sender: addressDisplayNames.find(({ emailAddress }) => emailAddress === sender)?.displayName ?? sender,
          subject: subject || "no subject",
        },
      })),
  };
}`
);

export const fakeGmailEachMailOfThreadWatch = newMailWatchOf(
  "in:inbox is:unread",
  `
async function run(api) {
  const { data } = api.readResult;
  if (!data) { throw new Error("unexpected shape"); }
  const messages = (data.threads ?? []).flatMap((thread) => thread.messages);
  return { values: messages.map(({ id }) => ({ key: id, values: { mail: "new" } })) };
}`
);
