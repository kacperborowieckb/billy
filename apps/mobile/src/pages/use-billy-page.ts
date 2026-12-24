import type { PageUpdateState } from "@repo/contracts/billy-page";
import { useCallback, useEffect, useState } from "react";

import { openPage, refreshPage } from "./open-page";
import type { PageView } from "./open-page";
import { startPageUpdate } from "./page-update";
import { usePageReading } from "./use-page-reading";

const opening: PageView = { kind: "opening" };

export const useBillyPage = (pageId: string) => {
  const { view, setView, read, stop, requests } =
    usePageReading<PageView>(opening);
  const [tapped, setTapped] = useState<PageUpdateState>();
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    setView(opening);
    setTapped(undefined);
    read((reading) => openPage(pageId, reading));
    return stop;
  }, [pageId, read, setView, stop]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    const known = view.kind === "shown" ? view.page : null;
    try {
      await read((reading) => refreshPage(pageId, known, reading));
      setTapped(undefined);
    } finally {
      setIsRefreshing(false);
    }
  }, [pageId, read, view]);

  const startUpdate = useCallback(async () => {
    if (requests === undefined) {
      return;
    }
    setTapped({ status: "running" });
    setTapped(await startPageUpdate(requests, pageId));
  }, [pageId, requests]);

  const shownUpdate = view.kind === "shown" ? view.page.update : undefined;
  const update = shownUpdate && (tapped ?? shownUpdate);

  return { view, isRefreshing, refresh, update, startUpdate };
};
