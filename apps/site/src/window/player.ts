import { restingBoxOf } from "../paper/scale";
import { Sheet } from "../paper/sheet";
import type { Card, CardContent } from "./card";
import { conversations } from "./conversations";
import type { Conversation, Line } from "./conversations";
import { isStill, leavingMilliseconds, swap } from "./motion";
import { performerOn } from "./performer";
import { onSwipe } from "./swipe";
import { Thread } from "./thread";
import { hasStarted, inSequence, pause, stop, waitsOfNewRun } from "./timing";
import type { Wait } from "./timing";

const turnShift = 24;
const untilNextStarts = 80;
const readingSeconds = 8;
const untilPageIsSharp = 600;
const untilBillyComes = 450;
const longestFontWait = 1200;
const untilLayoutRests = 120;
const longestAct = 60;
const composingMilliseconds = 1300;
const workingMilliseconds = 1100;
const decidingMilliseconds = 2600;
const aimingMilliseconds = 400;
const longestAim = 15;

const find = <Found extends Element = HTMLElement>(selector: string) => {
  const found = document.querySelector<Found>(selector);
  if (!found) {
    throw new Error(`The page has no ${selector}`);
  }
  return found;
};

const examples = [
  ...document.querySelectorAll<HTMLButtonElement>("[data-example]"),
];
const turns = document.querySelectorAll<HTMLButtonElement>("[data-turn]");
const pagerWords = find(".pager-words");
const pagerName = find(".pager-name");
const pagerNote = find(".pager-note");
const pagerDots = document.querySelectorAll(".dots-of-pager i");
const frame = find(".window");
const room = find(".chat");
const composer = find(".write");
const touched = find(".seat");
const sheet = new Sheet(document.body);
const billy = performerOn(sheet, touched, conversations[0].place);
const thread = new Thread(room, composer);

let chosen = 0;
let restedFor = 0;
let isPlaying = true;
let isGuided = true;

const readingTime = (words: string) => Math.min(2300, 700 + words.length * 20);
const answeringTime = (words: string) =>
  Math.min(1900, 800 + words.length * 14);
const keyTime = (key: string) =>
  28 + Math.random() * 38 + (key === " " ? 26 : 0);

const typeAndSend = async (words: string, wait: Wait) => {
  await inSequence([...words], (key, index) => {
    thread.write(words.slice(0, index + 1));
    return wait(keyTime(key));
  });
  await wait(380);
  thread.press(true);
  await wait(110);
  thread.press(false);
  thread.send(words);
};

const answer = async (words: string, wait: Wait) => {
  billy.act("think", longestAct);
  const bubble = thread.startTyping();
  await wait(answeringTime(words));
  thread.finishTyping(bubble, words);
  billy.act("idle");
  await wait(readingTime(words));
};

const waitWhileAimed = async (
  card: Card,
  wait: Wait,
  left = longestAim
): Promise<void> => {
  if (left > 0 && card.isAimedAt) {
    await wait(aimingMilliseconds);
    await waitWhileAimed(card, wait, left - 1);
  }
};

const yesByItself = async (card: Card, wait: Wait) => {
  await wait(decidingMilliseconds);
  await waitWhileAimed(card, wait);
  if (card.isLedByVisitor) {
    return card.answer;
  }
  card.press(true);
  await wait(130);
  card.press(false);
  return card.isLedByVisitor ? card.answer : true;
};

const show = async (content: CardContent, wait: Wait) => {
  billy.act("gnaw", longestAct);
  const bubble = thread.startTyping();
  await wait(composingMilliseconds);
  const card = thread.openCard(bubble, content);
  billy.act("idle");
  if (!content.ask) {
    await wait(decidingMilliseconds);
    if (!card.isLedByVisitor) {
      card.explore();
    }
    await wait(700);
    return;
  }
  const isYes = await Promise.race([card.answer, yesByItself(card, wait)]);
  await wait(0);
  if (!isYes) {
    card.decline();
    await wait(500);
    await answer(content.ask.otherwise, wait);
    return stop;
  }
  card.start();
  billy.act("gnaw", longestAct);
  await wait(workingMilliseconds);
  card.finish();
  billy.act("idle");
  await wait(1200);
};

const perform = async (line: Line, wait: Wait) => {
  if (line.from === "card") {
    return show(line, wait);
  }
  if (line.from === "time") {
    thread.time(line.words);
    await wait(700);
    return;
  }
  if (line.from === "you") {
    await typeAndSend(line.words, wait);
    await wait(650);
    return;
  }
  await answer(line.words, wait);
};

const play = async (conversation: Conversation, wait: Wait) => {
  isPlaying = true;
  const result = await inSequence(conversation.lines, (line) =>
    perform(line, wait)
  );
  billy.act(result === stop ? "idle" : conversation.ending);
  isPlaying = false;
  restedFor = 0;
};

const mark = (index: number, direction: number) => {
  chosen = index;
  for (const [other, button] of examples.entries()) {
    button.setAttribute("aria-pressed", String(other === index));
  }
  for (const [other, dot] of pagerDots.entries()) {
    dot.classList.toggle("is-here", other === index);
  }
  swap(
    pagerWords,
    () => {
      pagerName.textContent = conversations[index].name;
      pagerNote.textContent = conversations[index].note;
    },
    direction * turnShift
  );
};

const choose = async (index: number, direction = 0) => {
  const conversation = conversations[index];
  mark(index, direction);
  if (isStill) {
    thread.fill(conversation.lines);
    return;
  }
  const wait = waitsOfNewRun();
  isPlaying = true;
  thread.leave(-direction * turnShift);
  billy.act("idle");
  billy.goTo(conversation.place);
  await wait(leavingMilliseconds);
  thread.clear();
  thread.press(false);
  await wait(untilNextStarts);
  await play(conversation, wait);
};

const pick = (index: number, direction?: number) => {
  isGuided = false;
  if (index !== chosen || !isPlaying) {
    choose(index, direction);
  }
};

for (const [index, button] of examples.entries()) {
  button.addEventListener("click", () => pick(index));
}

const turn = (direction: number) => {
  pagerWords.setAttribute("aria-live", "polite");
  pick(
    (chosen + direction + conversations.length) % conversations.length,
    direction
  );
};

for (const button of turns) {
  button.addEventListener("click", () => turn(Number(button.dataset.turn)));
}
onSwipe(frame, room, turn);
room.addEventListener("click", ({ isTrusted, target }) => {
  if (isTrusted && (target as Element).closest("button")) {
    isGuided = false;
  }
});

const isBeingRead = () =>
  document.querySelector(
    ".words:hover, .window:hover, .examples :focus-visible, .window :focus-visible"
  ) !== null;

let before = performance.now();
const live = (now: number) => {
  const seconds = Math.min(0.05, (now - before) / 1000);
  before = now;
  billy.advance(seconds);
  restedFor = isPlaying || isBeingRead() ? 0 : restedFor + seconds;
  if (isGuided && restedFor > readingSeconds) {
    choose((chosen + 1) % conversations.length);
  }
  requestAnimationFrame(live);
};

const layOut = () => {
  sheet.fit();
  billy.stand(restingBoxOf(frame));
};

const followLayout = () => {
  let size = "";
  let later = 0;
  new ResizeObserver(([{ contentRect }]) => {
    const next = `${contentRect.width} ${contentRect.height}`;
    if (size !== "" && next !== size) {
      clearTimeout(later);
      later = window.setTimeout(layOut, untilLayoutRests);
    }
    size = next;
  }).observe(document.body);
};

const begin = async () => {
  await Promise.race([document.fonts.ready, pause(longestFontWait)]);
  if (isStill) {
    thread.fill(conversations[chosen].lines);
  } else if (!hasStarted()) {
    const wait = waitsOfNewRun();
    await wait(untilPageIsSharp);
    await play(conversations[0], wait);
  }
};

layOut();
followLayout();
if (isStill) {
  billy.hold("idle");
} else {
  touched.addEventListener("click", () => billy.act("hop"));
  setTimeout(billy.comeOut, untilBillyComes);
  requestAnimationFrame(live);
}
begin();
