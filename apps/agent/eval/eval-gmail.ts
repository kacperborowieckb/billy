import { createFakeMcpServer } from "../control/fake-mcp-server.ts";
import {
  fakeGmailAppointmentAt,
  fakeGmailInbox,
  fakeGmailThreadIds,
} from "../control/mcp-flow/fake-gmail-inbox.ts";
import type { FakeMail } from "../control/mcp-flow/fake-gmail-inbox.ts";
import {
  createFakeGmailMailbox,
  fakeGmailTools,
} from "../control/mcp-flow/fake-gmail.ts";
import type { SeedGmailThreads } from "./eval-contract.ts";

const newestMailAgeMillis = 60 * 60 * 1000;

const newestMailAt = Math.max(
  ...fakeGmailInbox.map(({ date }) => Date.parse(date))
);

const dayAndMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

const weekday = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  timeZone: "UTC",
});

const fullDayOf = (day: Date) =>
  `${weekday.format(day)} ${dayAndMonth.format(day)} ${day.getUTCFullYear()}`;

const laterMail = (mail: FakeMail, laterMillis: number): FakeMail => {
  const appointment = new Date(fakeGmailAppointmentAt);
  const laterAppointment = new Date(appointment.getTime() + laterMillis);
  const withLaterAppointment = (text: string) =>
    text
      .replaceAll(fullDayOf(appointment), fullDayOf(laterAppointment))
      .replaceAll(
        dayAndMonth.format(appointment),
        dayAndMonth.format(laterAppointment)
      );
  return {
    ...mail,
    date: new Date(Date.parse(mail.date) + laterMillis).toISOString(),
    subject: withLaterAppointment(mail.subject),
    body: withLaterAppointment(mail.body),
  };
};

export const recentGmailInbox = (
  threads: SeedGmailThreads,
  nowMillis: number
): readonly FakeMail[] => {
  const threadIds = new Set<string>(
    threads.map((name) => fakeGmailThreadIds[name])
  );
  return fakeGmailInbox
    .filter(({ threadId }) => threadIds.has(threadId))
    .map((mail) =>
      laterMail(mail, nowMillis - newestMailAgeMillis - newestMailAt)
    );
};

export const createEvalGmail = (mails: readonly FakeMail[]) => {
  const server = createFakeMcpServer({
    tools: fakeGmailTools,
    answerTool: createFakeGmailMailbox({ mails }).answerTool,
  });
  server.speakModernEra(true);
  return server;
};
