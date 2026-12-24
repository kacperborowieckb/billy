import { useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { openPageList } from "./open-page";
import type { PageListView } from "./open-page";
import { usePageReading } from "./use-page-reading";

export const usePageList = () => {
  const { view, read, stop } = usePageReading<PageListView>({
    kind: "opening",
  });

  useFocusEffect(
    useCallback(() => {
      read(openPageList);
      return stop;
    }, [read, stop])
  );

  return { view, reload: () => read(openPageList) };
};
