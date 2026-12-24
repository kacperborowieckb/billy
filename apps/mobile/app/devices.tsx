import type { Pairing } from "@repo/contracts/device-socket";
import type { DeviceSummary } from "@repo/contracts/devices";
import { Redirect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Text, View } from "react-native";

import { ItemRow } from "../src/blocks/item-row";
import { NativeButton } from "../src/blocks/native-button";
import { Section } from "../src/blocks/section";
import { bodyStyle } from "../src/lab/lab-card";
import { listDevices, revokeDevice } from "../src/pairing/devices";
import type { DevicesResult } from "../src/pairing/devices";
import { usePairing } from "../src/pairing/pairing-provider";
import { tokens, useColors } from "../src/theme/theme";

const { space } = tokens;

type DeviceListState =
  | { readonly kind: "loading" }
  | { readonly kind: "shown"; readonly devices: readonly DeviceSummary[] }
  | { readonly kind: "failed"; readonly message: string };

const pairedOn = ({ pairedAt }: DeviceSummary) =>
  `Paired on ${new Date(pairedAt).toLocaleDateString()}`;

const confirm = (title: string, message: string, action: string) =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise<boolean>((resolve) => {
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: action, style: "destructive", onPress: () => resolve(true) },
    ]);
  });

const useDeviceList = (
  pairing: Pairing | undefined,
  endPairing: () => Promise<void>
) => {
  const [list, setList] = useState<DeviceListState>({ kind: "loading" });

  const reload = useCallback(async () => {
    if (pairing === undefined) {
      return;
    }
    setList({ kind: "loading" });
    const result = await listDevices(pairing);
    switch (result.kind) {
      case "done": {
        setList({ kind: "shown", devices: result.value });
        break;
      }
      case "notPaired": {
        await endPairing();
        break;
      }
      case "refused": {
        setList({ kind: "failed", message: result.message });
        break;
      }
      default: {
        return result satisfies never;
      }
    }
  }, [pairing, endPairing]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { list, reload };
};

const unpairAnywayWhenUnreachable = async (
  result: DevicesResult<unknown>,
  endPairing: () => Promise<void>
) => {
  if (result.kind !== "refused") {
    await endPairing();
    return;
  }
  const anyway = await confirm(
    "Billy did not answer",
    `${result.message} Unpair anyway? This iPhone forgets the pairing and its copies of the chat and the pages. Billy keeps it in the list of devices until you revoke it from another device or from Telegram.`,
    "Unpair anyway"
  );
  if (anyway) {
    await endPairing();
  }
};

const DeviceRow = ({
  device,
  onRevoke,
}: {
  device: DeviceSummary;
  onRevoke: (device: DeviceSummary) => void;
}) => (
  <View style={{ gap: space["space-2"], paddingVertical: space["space-2"] }}>
    <ItemRow
      label={`${device.deviceName}, ${pairedOn(device)}`}
      title={device.deviceName}
      detail={pairedOn(device)}
    />
    <NativeButton label="Revoke" onPress={() => onRevoke(device)} />
  </View>
);

const ShownDevices = ({
  devices,
  onRevoke,
  onUnpair,
}: {
  devices: readonly DeviceSummary[];
  onRevoke: (device: DeviceSummary) => void;
  onUnpair: () => void;
}) => {
  const colors = useColors();
  const thisDevice = devices.find((device) => device.thisDevice);
  const others = devices.filter((device) => !device.thisDevice);
  return (
    <View style={{ gap: space["space-4"] }}>
      <Section title="This iPhone" isFirst>
        {thisDevice === undefined ? null : (
          <ItemRow
            label={`${thisDevice.deviceName}, ${pairedOn(thisDevice)}`}
            title={thisDevice.deviceName}
            detail={pairedOn(thisDevice)}
          />
        )}
        <View style={{ marginTop: space["space-2"] }}>
          <NativeButton label="Unpair this iPhone" onPress={onUnpair} />
        </View>
      </Section>
      <Section title="Other devices">
        {others.length === 0 ? (
          <Text
            style={[
              bodyStyle(colors["ink-muted"], "400"),
              { marginTop: space["space-2"] },
            ]}
          >
            No other device is paired.
          </Text>
        ) : (
          others.map((device) => (
            <DeviceRow
              key={device.deviceId}
              device={device}
              onRevoke={onRevoke}
            />
          ))
        )}
      </Section>
    </View>
  );
};

const DeviceListView = ({
  list,
  reload,
  onRevoke,
  onUnpair,
}: {
  list: DeviceListState;
  reload: () => void;
  onRevoke: (device: DeviceSummary) => void;
  onUnpair: () => void;
}) => {
  const colors = useColors();
  switch (list.kind) {
    case "loading": {
      return <ActivityIndicator />;
    }
    case "failed": {
      return (
        <View style={{ gap: space["space-3"] }}>
          <Text style={bodyStyle(colors.ink, "400")}>{list.message}</Text>
          <NativeButton label="Try again" onPress={reload} />
        </View>
      );
    }
    case "shown": {
      return (
        <ShownDevices
          devices={list.devices}
          onRevoke={onRevoke}
          onUnpair={onUnpair}
        />
      );
    }
    default: {
      return list satisfies never;
    }
  }
};

export default function DevicesScreen() {
  const { state, endPairing } = usePairing();
  const pairing = state.status === "paired" ? state.pairing : undefined;
  const { list, reload } = useDeviceList(pairing, endPairing);

  if (state.status === "unpaired") {
    return <Redirect href="/connect" />;
  }

  const revoke = async (device: DeviceSummary) => {
    if (pairing === undefined) {
      return;
    }
    const sure = await confirm(
      `Revoke ${device.deviceName}?`,
      "It disconnects at once, cannot connect to Billy again, and deletes its copies of the chat and the pages when it is next online.",
      "Revoke"
    );
    if (!sure) {
      return;
    }
    const result = await revokeDevice(pairing, device.deviceId);
    if (result.kind === "notPaired") {
      await endPairing();
      return;
    }
    if (result.kind === "refused") {
      Alert.alert("Not revoked", result.message);
    }
    await reload();
  };

  const unpair = async () => {
    if (pairing === undefined) {
      return;
    }
    const sure = await confirm(
      "Unpair this iPhone?",
      "This iPhone disconnects from Billy and deletes its copies of the chat and the pages. To use the app again, pair it with a new code.",
      "Unpair"
    );
    if (!sure) {
      return;
    }
    await unpairAnywayWhenUnreachable(
      await revokeDevice(pairing, pairing.deviceId),
      endPairing
    );
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: space["space-4"] }}
    >
      <DeviceListView
        list={list}
        reload={reload}
        onRevoke={revoke}
        onUnpair={unpair}
      />
    </ScrollView>
  );
}
