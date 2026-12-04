import { PairingSchema } from "@repo/contracts/device-socket";
import type { Pairing } from "@repo/contracts/device-socket";
import { Option, Schema } from "effect";
import * as SecureStore from "expo-secure-store";

const pairingKey = "billy.pairing";

const thisDeviceOnly: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const PairingJsonSchema = Schema.fromJsonString(PairingSchema);

export const readPairing = async () => {
  const stored = await SecureStore.getItemAsync(pairingKey, thisDeviceOnly);
  return stored === null
    ? Option.none<Pairing>()
    : Schema.decodeUnknownOption(PairingJsonSchema)(stored);
};

export const savePairing = (pairing: Pairing) =>
  SecureStore.setItemAsync(
    pairingKey,
    Schema.encodeSync(PairingJsonSchema)(pairing),
    thisDeviceOnly
  );

export const deletePairing = () =>
  SecureStore.deleteItemAsync(pairingKey, thisDeviceOnly);
