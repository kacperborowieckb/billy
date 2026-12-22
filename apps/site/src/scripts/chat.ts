// A chat drawn after the iOS app that plays a short script: your message
// types into the Composer and lands in the thread, Billy's typing bubble fades
// in, and the thread scrolls up as each message lands, the way the app's list
// follows a new message. Presses, ticks and opened Receipts move the way the
// app's set cards, Open Loops and Receipts do. Every script can also be drawn
// at once, finished, so the page reads whole before (or without) any motion.

import { wisp } from "../wisp";
import {
  approvalStack,
  choose,
  closeLoop,
  messageOf,
  newest,
  plain,
  stackOf,
  typingStack,
} from "./markup";
import type { Message, Step } from "./markup";
import { frame, inSequence, wait } from "./timing";
import { isReduced } from "./watch";

const scrollMilliseconds = 340;
const scrollEasing = "cubic-bezier(0.23, 1, 0.32, 1)";
const pendingMilliseconds = 450;

const rowElement = (className: string, html: string) => {
  const element = document.createElement("div");
  element.className = className;
  element.innerHTML = html;
  return element;
};

const scrollUp = (moving: readonly HTMLElement[], tops: readonly number[]) => {
  const shifts = moving.map(
    (child, index) => (tops[index] ?? 0) - child.getBoundingClientRect().top
  );
  for (const [index, child] of moving.entries()) {
    const shift = shifts[index] ?? 0;
    if (shift) {
      child.animate(
        [{ transform: `translateY(${shift}px)` }, { transform: "none" }],
        { duration: scrollMilliseconds, easing: scrollEasing }
      );
    }
  }
  return shifts.at(-1) ?? 0;
};

export const createChat = (thread: HTMLElement, avatar = true) => {
  const screen = thread.closest(".phone-screen, [data-chat]");
  const composer = screen?.querySelector<HTMLElement>("[data-composer]");
  const field = screen?.querySelector<HTMLElement>("[data-field]");
  const send = screen?.querySelector<HTMLElement>("[data-send]");
  const placeholder = field?.textContent ?? "";
  const portrait = avatar
    ? `<span class="chat-avatar">${wisp(36)}
</span>`
    : "";
  let run = 0;
  let last: HTMLElement | null = null;
  let dots: HTMLElement | null = null;

  const row = (who: "you" | "him", message: Message) => {
    const element = rowElement(
      `chat-row chat-row--${who}`,
      stackOf(message, who === "him" ? portrait : "")
    );
    if (last?.matches(`.chat-row--${who}:not(.chat-row--card)`)) {
      last.classList.add("is-grouped");
      element.classList.add("is-follow");
    }
    last = element;
    return element;
  };

  const approvalRow = (step: Required<Pick<Step, "approval">>) => {
    const element = rowElement(
      "chat-row chat-row--him chat-row--card",
      approvalStack(step.approval)
    );
    last = element;
    return element;
  };

  const stamp = (text: string) => {
    const element = rowElement("chat-stamp", "");
    element.textContent = text;
    last = element;
    return element;
  };

  const resetComposer = () => {
    composer?.classList.remove("is-typing");
    if (field) {
      field.textContent = placeholder;
    }
  };

  const add = async (element: HTMLElement) => {
    const older = ([...thread.children] as HTMLElement[]).filter(
      (child) => child !== dots
    );
    const tops = older.map((child) => child.getBoundingClientRect().top);
    dots?.remove();
    dots = null;
    thread.append(element);
    if (!isReduced()) {
      const shift = scrollUp(older, tops) || element.offsetHeight;
      element.animate(
        [{ transform: `translateY(${shift}px)` }, { transform: "none" }],
        { duration: scrollMilliseconds, easing: scrollEasing }
      );
    }
    await frame();
  };

  const typeIn = async (text: string, live: () => boolean) => {
    if (!(field && composer) || isReduced()) {
      return;
    }
    composer.classList.add("is-typing");
    const ends = Array.from(
      { length: Math.ceil(text.length / 2) },
      (_, k) => (k + 1) * 2
    );
    await inSequence(ends, (end) => {
      if (live()) {
        field.textContent = text.slice(0, end);
      }
      return wait(Math.min(64, 1700 / text.length));
    });
    await wait(200);
    if (!live()) {
      return;
    }
    send?.classList.add("is-pressed");
    await wait(140);
    send?.classList.remove("is-pressed");
    if (live()) {
      resetComposer();
    }
  };

  const sendYours = async (html: string) => {
    const element = row("you", { text: html });
    element.classList.add("is-pending");
    await add(element);
    window.setTimeout(
      () => element.classList.remove("is-pending"),
      pendingMilliseconds
    );
  };

  const typing = async (ms: number) => {
    const element = rowElement(
      "chat-row chat-row--him is-dots",
      typingStack(portrait)
    );
    element.style.setProperty("--thinking-time", `${ms}ms`);
    element.classList.add("is-fading");
    await add(element);
    element.classList.remove("is-fading");
    dots = element;
    await wait(ms);
  };

  const pressable = (label: string) =>
    [...thread.querySelectorAll<HTMLElement>("[data-press]")].findLast(
      (button) => button.dataset.press === label
    );

  const press = async (label: string, live: () => boolean) => {
    const button = pressable(label);
    if (!button) {
      return;
    }
    button.classList.add("is-pressed");
    await wait(160);
    button.classList.remove("is-pressed");
    if (!live()) {
      return;
    }
    choose(button);
    await wait(520);
  };

  const newestLoops = () => {
    const card = [...thread.querySelectorAll(".card")].findLast((element) =>
      element.querySelector("[data-loop]")
    );
    return [...(card?.querySelectorAll("[data-loop]") ?? [])];
  };

  const tickAll = (gap: number, live: () => boolean) =>
    inSequence(newestLoops(), (loop) => {
      if (!live()) {
        return;
      }
      closeLoop(loop);
      return wait(gap);
    });

  const openReceipt = () =>
    newest(thread, "[data-receipt]")?.classList.add("is-open");

  const say = async (step: Step, live: () => boolean) => {
    if (step.stamp) {
      await add(stamp(step.stamp));
      await wait(250);
    }
    if (step.you) {
      await typeIn(plain(step.you), live);
      if (live()) {
        await sendYours(step.you);
        await wait(step.after ?? 650);
      }
    }
    if (step.typing && live()) {
      await typing(step.typing);
    }
    if (step.him && live()) {
      const reply = row("him", messageOf(step.him));
      if (step.completed) {
        reply.classList.add("completed");
      }
      await add(reply);
      await wait(step.after ?? 900);
    }
    if (step.approval && live()) {
      await add(approvalRow({ approval: step.approval }));
      await wait(step.after ?? 900);
    }
  };

  const act = async (step: Step, live: () => boolean) => {
    if (step.press && live()) {
      await press(step.press, live);
    }
    if (step.tick !== undefined && live()) {
      await tickAll(step.tick, live);
    }
    if (step.open && live()) {
      openReceipt();
      await wait(500);
    }
    const spoke = step.you || step.him || step.approval;
    if (step.after && !spoke && live()) {
      await wait(step.after);
    }
  };

  const play = async (step: Step, live: () => boolean) => {
    if (live()) {
      await say(step, live);
      await act(step, live);
    }
  };

  const drawStill = (step: Step) => {
    if (step.stamp) {
      thread.append(stamp(step.stamp));
    }
    if (step.you) {
      thread.append(row("you", { text: step.you }));
    }
    if (step.him) {
      thread.append(row("him", messageOf(step.him)));
    }
    if (step.approval) {
      thread.append(approvalRow({ approval: step.approval }));
    }
    if (step.press) {
      const button = pressable(step.press);
      if (button) {
        choose(button);
      }
    }
    if (step.tick !== undefined) {
      for (const loop of newestLoops()) {
        closeLoop(loop);
      }
    }
    if (step.open) {
      openReceipt();
    }
  };

  const clear = () => {
    thread.replaceChildren();
    last = null;
    dots = null;
  };

  const showStill = (script: readonly Step[]) => {
    clear();
    thread.classList.add("is-still");
    for (const step of script) {
      drawStill(step);
    }
  };

  const carryOn = async (script: readonly Step[]) => {
    run += 1;
    const id = run;
    const live = () => id === run;
    if (isReduced()) {
      for (const step of script) {
        drawStill(step);
      }
      return;
    }
    await frame();
    thread.classList.remove("is-clearing", "is-still");
    await inSequence(script, (step) => play(step, live));
  };

  return {
    showFinished: showStill,
    carryOn,

    async play(script: readonly Step[], earlier: readonly Step[] = []) {
      run += 1;
      const id = run;
      const live = () => id === run;
      resetComposer();
      if (isReduced()) {
        showStill([...earlier, ...script]);
        return;
      }
      if (thread.children.length > earlier.length) {
        thread.classList.remove("is-still");
        thread.classList.add("is-clearing");
        await wait(200);
      }
      if (!live()) {
        return;
      }
      showStill(earlier);
      await carryOn(script);
    },

    stop() {
      run += 1;
      for (const child of thread.children) {
        for (const animation of child.getAnimations({ subtree: true })) {
          animation.cancel();
        }
      }
      dots?.remove();
      dots = null;
      for (const pending of thread.querySelectorAll(".is-pending")) {
        pending.classList.remove("is-pending");
      }
      thread.classList.remove("is-clearing");
      resetComposer();
    },
  };
};
