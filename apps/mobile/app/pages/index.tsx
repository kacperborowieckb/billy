import type { BillyPageSummary } from "@repo/contracts/billy-page";
import { Redirect, Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Text, View } from "react-native";

import { ItemRow } from "../../src/blocks/item-row";
import { NativeButton } from "../../src/blocks/native-button";
import { bodyStyle } from "../../src/lab/lab-card";
import { foundPages, progressName } from "../../src/pages/found-pages";
import type { PageListView } from "../../src/pages/open-page";
import { usePageList } from "../../src/pages/use-page-list";
import { usePairing } from "../../src/pairing/pairing-provider";
import { tokens, useColors } from "../../src/theme/theme";

const { space } = tokens;

const progressDetail = "Your Routines and their numbers";

const lastUsedOn = ({ lastUsedAt }: BillyPageSummary) =>
  `Last used on ${new Date(lastUsedAt).toLocaleDateString()}`;

const Note = ({ text }: { text: string }) => {
  const colors = useColors();
  return <Text style={bodyStyle(colors["ink-muted"], "400")}>{text}</Text>;
};

const PageRow = ({ page }: { page: BillyPageSummary }) => {
  const router = useRouter();
  const lastUsed = lastUsedOn(page);
  return (
    <ItemRow
      label={`${page.name}, ${lastUsed}`}
      title={page.name}
      detail={lastUsed}
      onPress={() =>
        router.push({
          pathname: "/pages/[page]",
          params: { page: page.pageId },
        })
      }
    />
  );
};

const ProgressRow = () => {
  const router = useRouter();
  return (
    <ItemRow
      label={`${progressName}, ${progressDetail}`}
      title={progressName}
      detail={progressDetail}
      onPress={() => router.push("/progress")}
    />
  );
};

const ListState = ({
  view,
  hasFound,
  onTryAgain,
}: {
  view: PageListView;
  hasFound: boolean;
  onTryAgain: () => void;
}) => {
  switch (view.kind) {
    case "opening": {
      return <ActivityIndicator />;
    }
    case "shown": {
      return (
        <View style={{ gap: space["space-3"] }}>
          {view.pages.length === 0 ? (
            <Note text="No other pages yet. Ask Billy in the chat to make one." />
          ) : null}
          {view.pages.length > 0 && !hasFound ? (
            <Note text="No page has this name." />
          ) : null}
          {view.isLastKnown ? (
            <Note text="Billy did not answer. This is the last known list." />
          ) : null}
        </View>
      );
    }
    case "notAllowed": {
      return <Note text="Your other pages do not open on this iPhone." />;
    }
    case "notOpened": {
      return (
        <View style={{ gap: space["space-3"] }}>
          <Note text="Billy did not answer. Check the network and try again." />
          <NativeButton label="Try again" onPress={onTryAgain} />
        </View>
      );
    }
    default: {
      return view satisfies never;
    }
  }
};

export default function PagesScreen() {
  const { state } = usePairing();
  const { view, reload } = usePageList();
  const [search, setSearch] = useState("");

  if (state.status === "unpaired") {
    return <Redirect href="/connect" />;
  }

  const { pages, hasProgress } = foundPages(
    view.kind === "shown" ? view.pages : [],
    search
  );

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: "Search pages",
            autoCapitalize: "none",
            hideWhenScrolling: false,
            onChangeText: ({ nativeEvent }) => setSearch(nativeEvent.text),
          },
        }}
      />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{
          padding: space["space-4"],
          gap: space["space-3"],
        }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        data={pages}
        keyExtractor={({ pageId }) => pageId}
        renderItem={({ item }) => <PageRow page={item} />}
        ListHeaderComponent={hasProgress ? ProgressRow : undefined}
        ListFooterComponent={
          <ListState
            view={view}
            hasFound={hasProgress || pages.length > 0}
            onTryAgain={reload}
          />
        }
      />
    </>
  );
}
