import { useCallback, useRef, useState } from "react";

import type { PhoneCache } from "./phone-cache";
import { readMarkerOf } from "./read-marker";
import type { ReadMarker } from "./read-marker";

export const useReadMarker = (cache: PhoneCache | undefined) => {
  const [marker, setMarker] = useState(() => readMarkerOf(undefined));
  const current = useRef(marker);

  const update = useCallback(
    (change: (readMarker: ReadMarker) => ReadMarker) => {
      const next = change(current.current);
      if (
        next.readCursor !== undefined &&
        next.readCursor !== current.current.readCursor
      ) {
        cache?.keepReadCursor(next.readCursor);
      }
      current.current = next;
      setMarker(next);
    },
    [cache]
  );

  const start = useCallback((opened: PhoneCache) => {
    current.current = readMarkerOf(opened.opened.readCursor);
    setMarker(current.current);
  }, []);

  return { marker, update, start };
};
