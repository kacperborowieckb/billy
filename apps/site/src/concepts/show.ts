import { whenActive } from "../scripts/watch";
import { createTalker } from "./talker";
import { talks } from "./talks";

const readingMilliseconds = 3200;

interface ShowOptions {
  host: HTMLElement;
  phone: HTMLElement;
  onTalk: (index: number) => void;
}

export const startShow = ({ host, phone, onTalk }: ShowOptions) => {
  const talker = createTalker(phone);
  let current = 0;
  let run = 0;
  let isWatched = false;

  const play = async (index: number) => {
    const talk = talks[index];
    if (!talk) {
      return;
    }
    run += 1;
    const id = run;
    current = index;
    onTalk(index);
    await talker.play(talk);
    if (id !== run || !isWatched) {
      return;
    }
    window.setTimeout(() => {
      if (id === run && isWatched) {
        play((index + 1) % talks.length);
      }
    }, readingMilliseconds);
  };

  const [first] = talks;
  if (first) {
    talker.rest(first);
  }
  whenActive(host, (active) => {
    isWatched = active;
    if (active) {
      play(current);
      return;
    }
    run += 1;
    const talk = talks[current];
    if (talk) {
      talker.finish(talk);
    }
  });
  return play;
};
