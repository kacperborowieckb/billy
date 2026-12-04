import {
  InstanceUrlSchema,
  PairingCodeSchema,
  pairingTargetOfLink,
} from "@repo/contracts/pairing";
import type { PairingTarget } from "@repo/contracts/pairing";
import { Option, Schema } from "effect";
import Constants from "expo-constants";

const hostedInstanceUrl = Schema.decodeUnknownOption(InstanceUrlSchema)(
  Constants.expoConfig?.extra?.hostedInstanceUrl
);

const hostedTargetOfCode = (text: string) =>
  Option.all({
    instanceUrl: hostedInstanceUrl,
    code: Schema.decodeUnknownOption(PairingCodeSchema)(text.toLowerCase()),
  });

export const pairingTargetOfText = (
  text: string
): Option.Option<PairingTarget> => {
  const trimmed = text.trim();
  return pairingTargetOfLink(trimmed).pipe(
    Option.orElse(() => hostedTargetOfCode(trimmed))
  );
};

export const acceptsBareCode = Option.isSome(hostedInstanceUrl);
