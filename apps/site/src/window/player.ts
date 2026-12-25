import { conversations } from "./conversations";
import type { Conversation, Line, Page } from "./conversations";
import type { PageCard } from "./page-card";
import { performerOn } from "./performer";
import { onSwipe } from "./swipe";
import { finishTyping, Thread } from "./thread";
import { hasStarted, inSequence, pause, waitsOfNewRun } from "./timing";
import type { Wait } from "./timing";

const leavingMilliseconds = 280;
const readingSeconds = 8;
const longestFontWait = 1200;
const longestAct = 60;
const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;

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
const canvas = find<HTMLCanvasElement>(".window canvas");
const billy = performerOn(frame, canvas, conversations[0].place);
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

let openCard: PageCard | undefined;

const submit = async (card: PageCard, wait: Wait) => {
  card.pointAtButton();
  await wait(560);
  card.press(true);
  await wait(170);
  card.finish();
  billy.act("idle");
  await wait(1300);
};

const workOn = async (page: Page, wait: Wait) => {
  billy.act("gnaw", longestAct);
  const card = thread.openPage(page);
  openCard = card;
  await wait(650);
  await inSequence(page.items, async (_, index) => {
    card.pointAtItem(index);
    await wait(620);
    if (page.chosen.includes(index)) {
      card.choose(index);
      await wait(420);
    }
  });
  if (page.isApproved) {
    await submit(card, wait);
    return;
  }
  card.pointAtButton();
  billy.act("idle");
  await wait(700);
};

const perform = async (line: Line, wait: Wait) => {
  if (line.from === "page") {
    await workOn(line, wait);
    return;
  }
  if (line.from === "approval") {
    if (openCard) {
      await submit(openCard, wait);
    }
    return;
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
  if (line.from === "choices") {
    const choices = thread.offer(line.words);
    await wait(1500);
    choices.children[line.picked].classList.add("is-pressed");
    await wait(190);
    thread.pick(choices, line.picked);
    await wait(650);
    return;
  }
  billy.act("think", longestAct);
  const bubble = thread.startTyping();
  await wait(answeringTime(line.words));
  finishTyping(bubble, line.words);
  billy.act("idle");
  await wait(readingTime(line.words));
};

const play = async (conversation: Conversation, wait: Wait) => {
  isPlaying = true;
  await inSequence(conversation.lines, (line) => perform(line, wait));
  billy.act(conversation.ending);
  isPlaying = false;
  restedFor = 0;
};

const mark = (index: number) => {
  chosen = index;
  for (const [other, button] of examples.entries()) {
    button.setAttribute("aria-pressed", String(other === index));
  }
  for (const [other, dot] of pagerDots.entries()) {
    dot.classList.toggle("is-here", other === index);
  }
  pagerName.textContent = conversations[index].name;
  pagerNote.textContent = conversations[index].note;
};

const choose = async (index: number) => {
  const conversation = conversations[index];
  mark(index);
  if (isStill) {
    thread.fill(conversation.lines);
    return;
  }
  const wait = waitsOfNewRun();
  isPlaying = true;
  room.classList.add("is-leaving");
  billy.act("idle");
  billy.goTo(conversation.place);
  await wait(leavingMilliseconds);
  thread.clear();
  thread.press(false);
  room.classList.remove("is-leaving");
  await wait(250);
  await play(conversation, wait);
};

const pick = (index: number) => {
  isGuided = false;
  if (index !== chosen) {
    choose(index);
  }
};

for (const [index, button] of examples.entries()) {
  button.addEventListener("click", () => pick(index));
}

const turn = (direction: number) => {
  pagerWords.setAttribute("aria-live", "polite");
  pick((chosen + direction + conversations.length) % conversations.length);
};

for (const button of turns) {
  button.addEventListener("click", () => turn(Number(button.dataset.turn)));
}
onSwipe(frame, room, turn);

const isBeingRead = () =>
  document.querySelector(
    ".words:hover, .window:hover, .examples :focus-visible"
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

const begin = async () => {
  await Promise.race([document.fonts.ready, pause(longestFontWait)]);
  if (isStill) {
    thread.fill(conversations[chosen].lines);
  } else if (!hasStarted()) {
    await play(conversations[0], waitsOfNewRun());
  }
};

if (isStill) {
  billy.hold("idle");
} else {
  canvas.addEventListener("click", () => billy.act("hop"));
  requestAnimationFrame(live);
}
begin();
