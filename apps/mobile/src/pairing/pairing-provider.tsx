import type { Pairing } from "@repo/contracts/device-socket";
import { Option } from "effect";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

import { clearOutboxFiles } from "../chat/attachment-store";
import { clearOpenedDocuments } from "../chat/open-document";
import { clearPhoneCache } from "../chat/phone-cache";
import { openPhoneCacheDatabase } from "../chat/phone-cache-database";
import { deletePairing, readPairing, savePairing } from "./pairing-store";

export type PairingState =
  | { readonly status: "loading" }
  | { readonly status: "unpaired" }
  | { readonly status: "paired"; readonly pairing: Pairing };

interface PairingContextValue {
  readonly state: PairingState;
  readonly keepPairing: (pairing: Pairing) => Promise<void>;
  readonly endPairing: () => Promise<void>;
}

const PairingContext = createContext<PairingContextValue>({
  state: { status: "loading" },
  keepPairing: () => Promise.resolve(),
  endPairing: () => Promise.resolve(),
});

export const usePairing = () => useContext(PairingContext);

const stateOf = (pairing: Option.Option<Pairing>): PairingState =>
  Option.match(pairing, {
    onNone: () => ({ status: "unpaired" }),
    onSome: (stored) => ({ status: "paired", pairing: stored }),
  });

const settledEach = (tasks: readonly (() => Promise<unknown> | unknown)[]) =>
  Promise.allSettled(tasks.map(async (task) => await task()));

const clearThisDevice = () =>
  settledEach([
    deletePairing,
    () => clearPhoneCache(openPhoneCacheDatabase),
    clearOpenedDocuments,
    clearOutboxFiles,
  ]);

export const PairingProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<PairingState>({ status: "loading" });
  const clearing = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    readPairing()
      .then((pairing) => setState(stateOf(pairing)))
      .catch(() => setState({ status: "unpaired" }));
  }, []);

  const keepPairing = useCallback(async (pairing: Pairing) => {
    await clearing.current;
    await savePairing(pairing);
    setState({ status: "paired", pairing });
  }, []);

  const endPairing = useCallback(async () => {
    setState({ status: "unpaired" });
    clearing.current = clearing.current.then(clearThisDevice);
    await clearing.current;
  }, []);

  const value = useMemo(
    () => ({ state, keepPairing, endPairing }),
    [state, keepPairing, endPairing]
  );

  return (
    <PairingContext.Provider value={value}>{children}</PairingContext.Provider>
  );
};
