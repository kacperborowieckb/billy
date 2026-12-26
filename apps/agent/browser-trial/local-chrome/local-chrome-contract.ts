import { Schema } from "effect";

export const chromesRoute = "/chromes";

export const chromeRouteOf = (id: string) => `${chromesRoute}/${id}`;

export const versionRouteOf = (id: string) => `${chromeRouteOf(id)}/version`;

export const connectionRouteOf = (id: string, connectionId: string) =>
  `${chromeRouteOf(id)}/connections/${connectionId}`;

export const ChromeStartSchema = Schema.Struct({
  timeZone: Schema.String,
  locale: Schema.String,
});

export const StartedChromeSchema = Schema.Struct({ id: Schema.String });

export const MessagesSchema = Schema.Array(Schema.String);
