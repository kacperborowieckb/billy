import type { Moment } from "./lab-run-schema.ts";

export const sentMessagesOf = ({ messages }: Moment) =>
  messages.flatMap(({ content }) => content ?? []);
