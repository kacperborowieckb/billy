import { mkdirSync, writeFileSync } from "node:fs";

import { filmSeconds } from "../src/story/format";
import { mixed } from "./mix";
import { waveFile } from "./track";

const folder = new URL("../public/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("sound.wav", folder), waveFile(mixed(filmSeconds)));
