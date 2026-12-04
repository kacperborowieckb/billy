import { Link, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SymbolView } from "expo-symbols";
import { Appearance, View } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ChatProvider } from "../src/chat/chat-provider";
import { PairingProvider } from "../src/pairing/pairing-provider";
import { tokens, useColors } from "../src/theme/theme";

Appearance.setColorScheme("light");

const HeaderLinks = () => {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", gap: tokens.space["space-4"] }}>
      <Link href="/talk" accessibilityLabel="Talk to Billy">
        <SymbolView name="waveform" tintColor={colors.forest} size={20} />
      </Link>
      <Link href="/lab" accessibilityLabel="Future ideas">
        <SymbolView name="sparkles" tintColor={colors.forest} size={20} />
      </Link>
      <Link href="/devices" accessibilityLabel="Devices">
        <SymbolView name="iphone" tintColor={colors.forest} size={20} />
      </Link>
    </View>
  );
};

export default function RootLayout() {
  const colors = useColors();
  return (
    <PairingProvider>
      <ChatProvider>
        <KeyboardProvider>
          <StatusBar style="auto" />
          <Stack
            screenOptions={{
              headerTitle: "Billy",
              contentStyle: { backgroundColor: colors.surface },
            }}
          >
            <Stack.Screen name="index" options={{ headerRight: HeaderLinks }} />
            <Stack.Screen
              name="connect"
              options={{
                headerTitle: "Connect to Billy",
                gestureEnabled: false,
              }}
            />
            <Stack.Screen
              name="lab"
              options={{ headerTitle: "Future ideas" }}
            />
            <Stack.Screen name="devices" options={{ headerTitle: "Devices" }} />
            <Stack.Screen
              name="detail"
              options={{
                presentation: "formSheet",
                sheetAllowedDetents: [0.4, 0.8],
                sheetGrabberVisible: true,
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="talk"
              options={{
                presentation: "formSheet",
                sheetAllowedDetents: [0.55],
                sheetGrabberVisible: true,
                headerShown: false,
              }}
            />
          </Stack>
        </KeyboardProvider>
      </ChatProvider>
    </PairingProvider>
  );
}
