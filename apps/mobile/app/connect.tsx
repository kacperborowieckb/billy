import { Option } from "effect";
import { CameraView, useCameraPermissions } from "expo-camera";
import type { BarcodeScanningResult } from "expo-camera";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { NativeButton } from "../src/blocks/native-button";
import { bodyStyle } from "../src/lab/lab-card";
import { pairDevice } from "../src/pairing/pair-device";
import { usePairing } from "../src/pairing/pairing-provider";
import {
  acceptsBareCode,
  pairingTargetOfText,
} from "../src/pairing/pairing-target";
import { tokens, useColors } from "../src/theme/theme";

const { space } = tokens;

const notAPairingLink = acceptsBareCode
  ? "This is not a pairing link or code. Check it and try again."
  : "This is not a pairing link. Paste the whole link that starts with billy://pair.";

const notKept =
  "The app could not keep the pairing on this iPhone. Ask for a new code and try again.";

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
    aspectRatio: 1,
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
      <View style={{ marginTop: space["space-4"] }}>
        <NativeButton
          label="Allow the camera"
          onPress={() => {
            requestPermission();
          }}
        />
      </View>
    </View>
  );
};

type PairingSource = "scan" | "paste" | "link";

type RetrySource = Exclude<PairingSource, "paste">;

const retryLabels: Record<RetrySource, string> = {
  scan: "Try the scanned code again",
  link: "Try the link again",
};

export default function ConnectScreen() {
  const colors = useColors();
  const router = useRouter();
  const { link } = useLocalSearchParams<{ link?: string }>();
  const { keepPairing } = usePairing();
  const [pasted, setPasted] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{
    readonly text: string;
    readonly source: RetrySource;
  } | null>(null);
  const busyRef = useRef(false);
  const lastScan = useRef<string | null>(null);

  const setBusyState = (value: boolean) => {
    busyRef.current = value;
    setBusy(value);
  };

  const scan = ({ data }: BarcodeScanningResult) => {
    if (busyRef.current || data === lastScan.current) {
      return;
    }
    lastScan.current = data;
    connect(data, "scan");
  };

  const connect = async (text: string, source: PairingSource) => {
    if (busyRef.current) {
      return;
    }
    const target = pairingTargetOfText(text);
    if (Option.isNone(target)) {
      setProblem(notAPairingLink);
      return;
    }
    setBusyState(true);
    setProblem(null);
    setFailed(null);
    const result = await pairDevice(target.value);
    const problemAfterPair =
      result.kind === "paired"
        ? await keepPairing(result.pairing)
            .then(() => null)
            .catch(() => notKept)
        : result.message;
    if (problemAfterPair === null) {
      router.replace("/");
      return;
    }
    setProblem(problemAfterPair);
    setFailed(source === "paste" ? null : { text, source });
    setBusyState(false);
  };

  const openedLink = useRef<string | null>(null);
  useEffect(() => {
    if (
      typeof link !== "string" ||
      openedLink.current === link ||
      busyRef.current
    ) {
      return;
    }
    openedLink.current = link;
    connect(link, "link");
  });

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
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors["control-line"],
            backgroundColor: colors["surface-raised"],
          },
        ]}
      />
      <NativeButton
        label={busy ? "Connecting…" : "Connect"}
        prominent
        disabled={busy || pasted.trim() === ""}
        onPress={() => connect(pasted, "paste")}
      />
      {problem === null ? null : (
        <Text
          accessibilityLiveRegion="polite"
          style={bodyStyle(colors.danger, "400")}
        >
          {problem}
        </Text>
      )}
      {failed === null || busy ? null : (
        <NativeButton
          label={retryLabels[failed.source]}
          onPress={() => connect(failed.text, failed.source)}
        />
      )}
    </ScrollView>
  );
}
