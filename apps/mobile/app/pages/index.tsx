import type { BillyPageSummary } from "@repo/contracts/billy-page";
import { Redirect, useRouter } from "expo-router";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

import { ItemRow } from "../../src/blocks/item-row";
import { NativeButton } from "../../src/blocks/native-button";
import { bodyStyle } from "../../src/lab/lab-card";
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

const PageRows = ({
  pages,
  onOpen,
}: {
  pages: readonly BillyPageSummary[];
  onOpen: (pageId: string) => void;
}) =>
  pages.length === 0 ? (
    <Note text="No other pages yet. Ask Billy in the chat to make one." />
  ) : (
    pages.map((page) => (
      <ItemRow
        key={page.pageId}
        label={`${page.name}, ${lastUsedOn(page)}`}
        title={page.name}
        detail={lastUsedOn(page)}
        onPress={() => onOpen(page.pageId)}
      />
    ))
  );

const PageListBody = ({
  view,
  onOpen,
  onTryAgain,
}: {
  view: PageListView;
  onOpen: (pageId: string) => void;
  onTryAgain: () => void;
}) => {
  switch (view.kind) {
    case "opening": {
      return <ActivityIndicator />;
    }
    case "shown": {
      return (
        <>
          <PageRows pages={view.pages} onOpen={onOpen} />
          {view.isLastKnown ? (
            <Note text="Billy did not answer. This is the last known list." />
          ) : null}
        </>
      );
    }
    case "notAllowed": {
      return <Note text="Your other pages do not open on this iPhone." />;
    }
    case "notOpened": {
      return (
        <>
          <Note text="Billy did not answer. Check the network and try again." />
          <NativeButton label="Try again" onPress={onTryAgain} />
        </>
      );
    }
    default: {
      return view satisfies never;
    }
  }
};

export default function PagesScreen() {
  const router = useRouter();
  const { state } = usePairing();
  const { view, reload } = usePageList();

  if (state.status === "unpaired") {
    return <Redirect href="/connect" />;
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: space["space-4"] }}
    >
      <View style={{ gap: space["space-3"] }}>
        <ItemRow
          label={`Progress, ${progressDetail}`}
          title="Progress"
          detail={progressDetail}
          onPress={() => router.push("/progress")}
        />
        <PageListBody
          view={view}
          onOpen={(pageId) =>
            router.push({ pathname: "/pages/[page]", params: { page: pageId } })
          }
          onTryAgain={reload}
        />
      </View>
    </ScrollView>
  );
}
