import type { Effect, Option } from "effect";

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
  const chosenPrimaryChannel = read("primary_channel");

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

  return { chosenPrimaryChannel, setPrimaryChannel };
};
