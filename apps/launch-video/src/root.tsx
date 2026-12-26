import { Composition } from "remotion";

import { Film } from "./film";
import { filmSeconds, framesPerSecond, screen } from "./story/format";

export const Root = () => (
  <Composition
    id="launch"
    component={Film}
    durationInFrames={Math.round(filmSeconds * framesPerSecond)}
    fps={framesPerSecond}
    width={screen.width}
    height={screen.height}
  />
);
