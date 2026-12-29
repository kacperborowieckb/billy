import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Appearance } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ChatProvider } from "../src/chat/chat-provider";
import { PairingProvider } from "../src/pairing/pairing-provider";
import { useColors } from "../src/theme/theme";

Appearance.setColorScheme("light");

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
            <Stack.Screen name="index" options={{ headerShown: false }} />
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
              name="grants"
              options={{ headerTitle: "Allowed without asking" }}
            />
            <Stack.Screen
              name="pages/index"
              options={{ headerTitle: "Pages" }}
            />
            <Stack.Screen
              name="pages/[page]"
              options={{ headerTitle: "Page" }}
            />
            <Stack.Screen
              name="live/[job]"
              options={{ headerTitle: "Live view" }}
            />
            <Stack.Screen
              name="progress"
              options={{ headerTitle: "Progress" }}
            />
            <Stack.Screen
              name="detail"
              options={{
                presentation: "formSheet",
                sheetAllowedDetents: [0.4, 0.8],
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
