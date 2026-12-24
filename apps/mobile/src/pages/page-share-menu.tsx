import type { LastPageValues, PageCopyForm } from "@repo/contracts/billy-page";
import type { Pairing } from "@repo/contracts/device-socket";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";

import { GlassMenu } from "../chat/glass-menu";
import type { GlassMenuItem } from "../chat/glass-menu";
import { shareCopy } from "../chat/open-document";
import { tokens } from "../theme/theme";
import { pageRequestsOf } from "./page-requests";
import { sharePage } from "./share-page";

const touch = tokens.size["size-touch"];

const failureTitle = "No copy";

const forms: readonly (Pick<GlassMenuItem, "label" | "systemImage"> & {
  readonly form: PageCopyForm;
})[] = [
  { form: "pdf", label: "PDF", systemImage: "doc.richtext" },
  { form: "picture", label: "Picture", systemImage: "photo" },
  { form: "csv", label: "Table", systemImage: "tablecells" },
];

const shareInSheet = async (
  pairing: Pairing,
  page: LastPageValues,
  form: PageCopyForm
) => {
  const shared = await sharePage(pageRequestsOf(pairing), page, form);
  if (shared.kind === "notCopied") {
    Alert.alert(failureTitle, shared.reason);
    return;
  }
  await shareCopy(shared.copy);
};

export const PageShareMenu = ({
  pairing,
  page,
}: {
  pairing: Pairing;
  page: LastPageValues;
}) => {
  const [isCopying, setIsCopying] = useState(false);

  const shareAs = async (form: PageCopyForm) => {
    setIsCopying(true);
    try {
      await shareInSheet(pairing, page, form);
    } catch (error) {
      console.warn("The copy was not shared", error);
      Alert.alert(failureTitle, "The copy did not open. Try again.");
    } finally {
      setIsCopying(false);
    }
  };

  if (isCopying) {
    return (
      <View
        accessibilityLabel="Making the copy"
        style={{ width: touch, height: touch, justifyContent: "center" }}
      >
        <ActivityIndicator />
      </View>
    );
  }
  return (
    <GlassMenu
      symbol="square.and.arrow.up"
      label="Share"
      surface="none"
      items={forms.map(({ form, ...item }) => ({
        ...item,
        onPress: () => {
          void shareAs(form);
        },
      }))}
    />
  );
};
