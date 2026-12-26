import "@fontsource-variable/newsreader/standard.css";
import "@fontsource-variable/newsreader/standard-italic.css";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AbsoluteFill,
  Audio,
  staticFile,
  useCurrentFrame,
  useDelayRender,
  useVideoConfig,
} from "remotion";

import { typeface } from "./ink/type";
import { Painter } from "./painter";
import { screen } from "./story/format";

const fontsUsed = ["400 40px", "520 200px", "italic 400 40px"];

const useFonts = () => {
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const [handle] = useState(() => delayRender("Load the typeface"));
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    const load = async () => {
      try {
        await Promise.all(
          fontsUsed.map((font) => document.fonts.load(`${font} "${typeface}"`))
        );
        setIsReady(true);
        continueRender(handle);
      } catch (error) {
        cancelRender(error);
      }
    };
    load();
  }, [handle, continueRender, cancelRender]);
  return isReady;
};

export const Film = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isReady = useFonts();
  const painter = useRef<Painter | null>(null);
  const time = frame / fps;
  const paint = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (canvas && isReady) {
        painter.current ??= new Painter(canvas, window.devicePixelRatio);
        painter.current.paint(time);
      }
    },
    [isReady, time]
  );
  return (
    <AbsoluteFill>
      <canvas
        ref={paint}
        style={{ width: screen.width, height: screen.height }}
      />
      <Audio src={staticFile("sound.wav")} />
    </AbsoluteFill>
  );
};
