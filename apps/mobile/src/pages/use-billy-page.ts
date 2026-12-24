import { useCallback, useEffect, useState } from "react";

import { openPage, refreshPage } from "./open-page";
import type { PageView } from "./open-page";
import { usePageReading } from "./use-page-reading";

const opening: PageView = { kind: "opening" };

export const useBillyPage = (pageId: string) => {
  const { view, setView, read, stop } = usePageReading<PageView>(opening);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    setView(opening);
    read((reading) => openPage(pageId, reading));
    return stop;
  }, [pageId, read, setView, stop]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    const known = view.kind === "shown" ? view.page : null;
    try {
      await read((reading) => refreshPage(pageId, known, reading));
    } finally {
      setIsRefreshing(false);
    }
  }, [pageId, read, view]);

  return { view, isRefreshing, refresh };
};
