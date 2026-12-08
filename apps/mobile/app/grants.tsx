import type { GrantView } from "@repo/contracts/grants";
import { Redirect, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { ActivityIndicator, Alert, ScrollView, Text, View } from "react-native";

import { ItemRow } from "../src/blocks/item-row";
import { NativeButton } from "../src/blocks/native-button";
import { useChat } from "../src/chat/chat-provider";
import { bodyStyle } from "../src/lab/lab-card";
import { usePairing } from "../src/pairing/pairing-provider";
import { tokens, useColors } from "../src/theme/theme";

const { space } = tokens;

const usesText = ({ uses, lastUsedAt }: GrantView) =>
  lastUsedAt === undefined
    ? "Not used yet"
    : `Used ${uses} ${uses === 1 ? "time" : "times"}, last on ${new Date(lastUsedAt).toLocaleDateString()}`;

const GrantRow = ({
  grant,
  onRevoke,
}: {
  grant: GrantView;
  onRevoke: (grant: GrantView) => void;
}) => {
  const detail = `${grant.service}: ${grant.tool}. ${usesText(grant)}`;
  return (
    <View style={{ gap: space["space-2"], paddingVertical: space["space-2"] }}>
      <ItemRow
        label={`${grant.target}, ${detail}`}
        title={grant.target}
        detail={detail}
      />
      <NativeButton label="Revoke" onPress={() => onRevoke(grant)} />
    </View>
  );
};

const Note = ({ text }: { text: string }) => {
  const colors = useColors();
  return <Text style={bodyStyle(colors["ink-muted"], "400")}>{text}</Text>;
};

const GrantList = ({
  grants,
  onRevoke,
}: {
  grants: readonly GrantView[];
  onRevoke: (grant: GrantView) => void;
}) =>
  grants.length === 0 ? (
    <Note text="Billy asks you before each send." />
  ) : (
    grants.map((grant) => (
      <GrantRow key={grant.grantId} grant={grant} onRevoke={onRevoke} />
    ))
  );

export default function GrantsScreen() {
  const { state } = usePairing();
  const chat = useChat();
  const readGrants = chat?.readGrants;
  const isConnected = chat?.status === "connected";

  useFocusEffect(
    useCallback(() => {
      if (isConnected) {
        readGrants?.();
      }
    }, [isConnected, readGrants])
  );

  if (state.status === "unpaired") {
    return <Redirect href="/connect" />;
  }

  const revoke = ({ grantId }: GrantView) => {
    if (chat?.revokeGrant(grantId) !== true) {
      Alert.alert(
        "Not revoked",
        "Billy did not answer. Check the network and try again."
      );
    }
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: space["space-4"] }}
    >
      {chat?.grants === undefined ? (
        <>
          <ActivityIndicator />
          {isConnected ? null : (
            <Note text="Connect to Billy to see this list." />
          )}
        </>
      ) : (
        <GrantList grants={chat.grants} onRevoke={revoke} />
      )}
    </ScrollView>
  );
}
