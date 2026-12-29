import { createElement, useEffect } from "react";

const same = (value) => value;

const listeners = new Set();

export const phoneState = {
  pairing: { status: "loading" },
  spoken: [],
  pictureLoads: "loaded",
  changeAppState: (state) => {
    for (const listener of listeners) {
      listener(state);
    }
  },
};

export const View = "View";
export const Text = "Text";
export const ScrollView = "ScrollView";
export const Pressable = "Pressable";
const loadedPicture = { source: { width: 1366, height: 768 } };

export const Image = (props) => {
  const { source, onLoad, onDisplay, onError } = props;
  useEffect(() => {
    if (phoneState.pictureLoads === "loaded") {
      onLoad?.(loadedPicture);
      onDisplay?.();
    }
    if (phoneState.pictureLoads === "failed") {
      onError?.({ error: "The picture is broken" });
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [source.uri]);
  return createElement("Image", props);
};
export const Button = "Button";
export const Host = "Host";

export const AppState = {
  addEventListener: (_event, listener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  },
};

export const AccessibilityInfo = {
  announceForAccessibility: (text) => phoneState.spoken.push(text),
};

export const useColorScheme = () => "light";
export const useSafeAreaInsets = () => ({ bottom: 34 });

export const buttonStyle = same;
export const controlSize = same;
export const disabled = (isDisabled) => ({ isDisabled });
export const tint = same;

export const createAnimatedComponent = same;
export const useReducedMotion = () => false;
export const cubicBezier = same;
export const Easing = { bezier: same };

export const Redirect = ({ href }) => createElement("Redirect", { href });
export const useLocalSearchParams = () => ({ job: phoneState.jobId });

export const usePairing = () => ({ state: phoneState.pairing });
