import { Effect, Option } from "effect";

import { defaultPrimaryChannel } from "../channels/channel-name.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { PreferenceWrite } from "./owner-preferences.ts";

interface PrimaryChannelStore<ReadError, WriteError> {
  readonly database: AgentStorage["Service"]["database"];
  readonly read: (
    key: "primary_channel"
  ) => Effect.Effect<Option.Option<ChannelName>, ReadError>;
  readonly write: (
    request: PreferenceWrite<"primary_channel">
  ) => Effect.Effect<void, WriteError>;
}

export const makePrimaryChannelPreference = <ReadError, WriteError>({
  database,
  read,
  write,
}: PrimaryChannelStore<ReadError, WriteError>) => {
  const primaryChannel = read("primary_channel").pipe(
    Effect.map(Option.getOrElse(() => defaultPrimaryChannel))
  );

  const setPrimaryChannel = (channel: ChannelName, eventId: string) =>
    database.transaction(() =>
      write({
        key: "primary_channel",
        value: channel,
        journalValue: channel,
        eventId,
        source: "owner",
      })
    );

  return { primaryChannel, setPrimaryChannel };
};
