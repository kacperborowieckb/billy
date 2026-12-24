import { wordsOfUpdate } from "@repo/billy-page/app-page";
import type {
  LastPageValues,
  PageUpdateState,
} from "@repo/contracts/billy-page";
import { Redirect, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NativeButton } from "../../src/blocks/native-button";
import { PressableScale } from "../../src/chat/pressable-scale";
import { useReplyTarget } from "../../src/chat/reply-target";
import { bodyStyle } from "../../src/lab/lab-card";
import { replyTargetOfPage } from "../../src/pages/ask-about-page";
import type { PageView } from "../../src/pages/open-page";
import { PageShareMenu } from "../../src/pages/page-share-menu";
import { PageWebView } from "../../src/pages/page-web-view";
import { useBillyPage } from "../../src/pages/use-billy-page";
import { usePairing } from "../../src/pairing/pairing-provider";
import { tokens, useColors } from "../../src/theme/theme";

const { space, size } = tokens;

const reasons = {
  gone: "This page is gone. Ask Billy in the chat for a new one.",
  notAllowed: "This page does not open on this iPhone.",
  notOpened: "Billy did not answer. Check the network and try again.",
} as const;

const PageReason = ({
  kind,
  onTryAgain,
}: {
  kind: keyof typeof reasons;
  onTryAgain: () => void;
}) => {
  const colors = useColors();
  return (
    <View style={{ gap: space["space-3"], padding: space["space-4"] }}>
      <Text style={bodyStyle(colors.ink, "400")}>{reasons[kind]}</Text>
      {kind === "gone" ? null : (
        <NativeButton label="Try again" onPress={onTryAgain} />
      )}
    </View>
  );
};

const PageBody = ({
  view,
  onTryAgain,
}: {
  view: PageView;
  onTryAgain: () => void;
}) => {
  switch (view.kind) {
    case "opening": {
      return <ActivityIndicator style={{ padding: space["space-4"] }} />;
    }
    case "shown": {
      return <PageWebView page={view.page} />;
    }
    default: {
      return <PageReason kind={view.kind} onTryAgain={onTryAgain} />;
    }
  }
};

const PageUpdateBar = ({
  update,
  onUpdate,
}: {
  update: PageUpdateState;
  onUpdate: () => void;
}) => {
  const colors = useColors();
  const words = wordsOfUpdate(update);
  return (
    <View
      style={{
        gap: space["space-2"],
        paddingHorizontal: space["space-4"],
        paddingVertical: space["space-3"],
      }}
    >
      {words === "" ? null : (
        <Text
          accessibilityLiveRegion="polite"
          style={bodyStyle(colors.ink, "400")}
        >
          {words}
        </Text>
      )}
      <NativeButton
        label="Update"
        onPress={onUpdate}
        disabled={update.status === "running"}
      />
    </View>
  );
};

const AskAboutPageBar = ({ page }: { page: LastPageValues }) => {
  const router = useRouter();
  const [, setReplyTarget] = useReplyTarget();
  const askAboutPage = () => {
    setReplyTarget(replyTargetOfPage(page));
    router.dismissTo("/");
  };
  return (
    <View
      style={{
        paddingHorizontal: space["space-4"],
        paddingVertical: space["space-3"],
      }}
    >
      <NativeButton label="Ask Billy about this page" onPress={askAboutPage} />
    </View>
  );
};

const RefreshButton = ({ onPress }: { onPress: () => void }) => {
  const colors = useColors();
  return (
    <PressableScale
      label="Refresh"
      onPress={onPress}
      style={{
        width: size["size-touch"],
        height: size["size-touch"],
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <SymbolView name="arrow.clockwise" tintColor={colors.ink} size={20} />
    </PressableScale>
  );
};

export default function PageScreen() {
  const { page: pageId } = useLocalSearchParams<{ page: string }>();
  const { state } = usePairing();
  const { view, isRefreshing, refresh, update, startUpdate } =
    useBillyPage(pageId);
  const insets = useSafeAreaInsets();

  if (state.status === "unpaired") {
    return <Redirect href="/connect" />;
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerTitle: view.kind === "shown" ? view.page.drawing.name : "Page",
          headerRight: () => (
            <View style={{ flexDirection: "row" }}>
              {state.status === "paired" && view.kind === "shown" ? (
                <PageShareMenu pairing={state.pairing} page={view.page} />
              ) : null}
              <RefreshButton onPress={refresh} />
            </View>
          ),
        }}
      />
      <ScrollView
        alwaysBounceVertical
        contentContainerStyle={{ flex: 1, paddingBottom: insets.bottom }}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={refresh} />
        }
      >
        <PageBody view={view} onTryAgain={refresh} />
        {update === undefined ? null : (
          <PageUpdateBar update={update} onUpdate={startUpdate} />
        )}
        {view.kind === "shown" ? <AskAboutPageBar page={view.page} /> : null}
      </ScrollView>
    </>
  );
}
