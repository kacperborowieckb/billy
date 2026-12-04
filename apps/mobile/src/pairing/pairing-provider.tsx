import type { Pairing } from "@repo/contracts/device-socket";
import { Option } from "effect";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";

import { clearPairing, readPairing, savePairing } from "./pairing-store";

export type PairingState =
  | { readonly status: "loading" }
  | { readonly status: "unpaired" }
  | { readonly status: "paired"; readonly pairing: Pairing };

interface PairingContextValue {
  readonly state: PairingState;
  readonly keepPairing: (pairing: Pairing) => Promise<void>;
  readonly forgetPairing: () => Promise<void>;
}

const PairingContext = createContext<PairingContextValue>({
  state: { status: "loading" },
  keepPairing: () => Promise.resolve(),
  forgetPairing: () => Promise.resolve(),
});

export const usePairing = () => useContext(PairingContext);

const stateOf = (pairing: Option.Option<Pairing>): PairingState =>
  Option.match(pairing, {
    onNone: () => ({ status: "unpaired" }),
    onSome: (stored) => ({ status: "paired", pairing: stored }),
  });

export const PairingProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<PairingState>({ status: "loading" });

  useEffect(() => {
    readPairing()
      .then((pairing) => setState(stateOf(pairing)))
      .catch(() => setState({ status: "unpaired" }));
  }, []);

  const keepPairing = useCallback(async (pairing: Pairing) => {
    await savePairing(pairing);
    setState({ status: "paired", pairing });
  }, []);

  const forgetPairing = useCallback(async () => {
    await clearPairing();
    setState({ status: "unpaired" });
  }, []);

  const value = useMemo(
    () => ({ state, keepPairing, forgetPairing }),
    [state, keepPairing, forgetPairing]
  );

  return (
    <PairingContext.Provider value={value}>{children}</PairingContext.Provider>
  );
};
