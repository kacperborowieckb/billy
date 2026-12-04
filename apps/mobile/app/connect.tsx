import { Option } from "effect";
import { CameraView, useCameraPermissions } from "expo-camera";
import type { BarcodeScanningResult } from "expo-camera";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";

import { PressableScale } from "../src/chat/pressable-scale";
import { bodyStyle, labelStyle } from "../src/lab/lab-card";
import { pairDevice } from "../src/pairing/pair-device";
import { usePairing } from "../src/pairing/pairing-provider";
import {
  acceptsBareCode,
  pairingTargetOfText,
} from "../src/pairing/pairing-target";
import { tokens, useColors } from "../src/theme/theme";

const { space } = tokens;
const scannerHeight = 280;

const notAPairingLink = acceptsBareCode
  ? "This is not a pairing link or code. Check it and try again."
  : "This is not a pairing link. Paste the whole link that starts with billy://pair.";

const pasteHint = acceptsBareCode
  ? "Paste the link or the code"
  : "Paste the link";

const Scanner = ({
  onScan,
}: {
  onScan: (result: BarcodeScanningResult) => void;
}) => {
  const colors = useColors();
  const [permission, requestPermission] = useCameraPermissions();
  const frame = {
    height: scannerHeight,
    borderRadius: tokens.radius["radius-lg"],
    overflow: "hidden" as const,
    backgroundColor: colors["surface-sunken"],
  };
  if (permission?.granted) {
    return (
      <View style={frame}>
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={onScan}
        />
      </View>
    );
  }
  return (
    <View
      style={[
        frame,
        {
          alignItems: "center",
          justifyContent: "center",
          padding: space["space-5"],
        },
      ]}
    >
      <Text
        style={[bodyStyle(colors["ink-muted"], "400"), { textAlign: "center" }]}
      >
        Billy uses the camera only to read the QR code.
      </Text>
      <PressableScale
        label="Allow the camera"
        onPress={() => {
          requestPermission();
        }}
        style={{ marginTop: space["space-4"] }}
      >
        <Text style={labelStyle(colors.forest, "700")}>Allow the camera</Text>
      </PressableScale>
    </View>
  );
};

export default function ConnectScreen() {
  const colors = useColors();
  const router = useRouter();
  const { keepPairing } = usePairing();
  const [pasted, setPasted] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const lastScan = useRef<string | null>(null);

  const scan = ({ data }: BarcodeScanningResult) => {
    if (data === lastScan.current) {
      return;
    }
    lastScan.current = data;
    connect(data);
  };

  const connect = async (text: string) => {
    if (busyRef.current) {
      return;
    }
    const target = pairingTargetOfText(text);
    if (Option.isNone(target)) {
      setProblem(notAPairingLink);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setProblem(null);
    const result = await pairDevice(target.value);
    if (result.kind === "paired") {
      await keepPairing(result.pairing);
      router.replace("/");
      return;
    }
    setProblem(result.message);
    busyRef.current = false;
    setBusy(false);
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        padding: space["space-5"],
        gap: space["space-4"],
      }}
    >
      <Text style={bodyStyle(colors.ink, "400")}>
        Scan the QR code that Billy or your Operator gave you, or paste the
        link. A code works once, for 10 minutes.
      </Text>
      <Scanner onScan={scan} />
      <TextInput
        accessibilityLabel={pasteHint}
        placeholder={pasteHint}
        placeholderTextColor={colors["ink-muted"]}
        value={pasted}
        onChangeText={setPasted}
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
        style={[
          bodyStyle(colors.ink, "400"),
          {
            minHeight: tokens.size["size-touch"],
            paddingHorizontal: space["space-4"],
            borderRadius: tokens.radius["radius-md"],
            borderWidth: 1,
            borderColor: colors["control-line"],
            backgroundColor: colors["surface-raised"],
          },
        ]}
      />
      <PressableScale
        label="Connect"
        disabled={busy || pasted.trim() === ""}
        onPress={() => connect(pasted)}
        style={{
          minHeight: tokens.size["size-touch"],
          borderRadius: tokens.radius["radius-pill"],
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.forest,
        }}
      >
        <Text style={labelStyle(colors["on-forest"], "700")}>
          {busy ? "Connecting…" : "Connect"}
        </Text>
      </PressableScale>
      {problem === null ? null : (
        <Text
          accessibilityLiveRegion="polite"
          style={bodyStyle(colors.danger, "400")}
        >
          {problem}
        </Text>
      )}
    </ScrollView>
  );
}
