// "What Billy keeps": three small windows that loop while the section is on
// screen. Notes: something you mentioned comes back when it matters. Still
// open: a new loop lands on top and the others step down. Errand: the steps
// tick and the bar fills. Under reduced motion each rests on its finished
// picture.
import { createChat } from "./chat";
import { loopRow } from "./markup";
import { noteLoops } from "./stories";
import { after, inSequence, repeat, wait } from "./timing";
import { isReduced, whenActive } from "./watch";

const reminders: readonly {
  title: string;
  line: string;
  time: string;
}[] = [
  {
    line: "owes you a contract",
    time: "5 days",
    title: "Tom",
  },
  {
    line: "runs out soon",
    time: "Mon",
    title: "Passport",
  },
  {
    line: "you promised a quote",
    time: "today",
    title: "Plumber",
  },
  {
    line: "has not paid you",
    time: "12 days",
    title: "Marta",
  },
  {
    line: "you said you would call",
    time: "Sunday",
    title: "Mum",
  },
];

const errand = [
  { title: "Found three places near you", note: "In 2 minutes" },
  { title: "You said yes", note: "19:02" },
  { title: "Table booked", note: "Fri 19:30" },
]
  .map((step) => loopRow(step, "brief"))
  .join("");

const reminderRow = (item: (typeof reminders)[number], slot: number) => {
  const row = document.createElement("div");
  row.className = "keep-row";
  row.style.setProperty("--slot", String(slot));
  row.innerHTML = `<i class="ring"></i><span class="item-body"><b>${item.title}</b><small>${item.line}</small></span><time>${item.time}</time>`;
  return row;
};

const startRows = (rows: HTMLElement) => {
  const list = reminders
    .slice(1, 4)
    .map((item, slot) => reminderRow(item, slot));
  rows.append(...list);
  let next = 4;
  // One turn: the oldest leaves, the rest step down, a new one lands on top.
  return async () => {
    const item = reminders[next % reminders.length];
    next += 1;
    const leaving = list.pop();
    leaving?.classList.add("is-leaving");
    window.setTimeout(() => leaving?.remove(), 320);
    for (const [slot, row] of list.entries()) {
      row.style.setProperty("--slot", String(slot + 1));
      row.classList.remove("is-fresh");
    }
    if (item) {
      const row = reminderRow(item, 0);
      row.classList.add("is-new", "is-fresh");
      rows.append(row);
      list.unshift(row);
      await wait(260);
      row.classList.remove("is-new");
    }
    await wait(2600);
  };
};

export const startKeeps = () => {
  const section = document.querySelector<HTMLElement>("[data-keeps]");
  const notes = section?.querySelector<HTMLElement>("[data-notes]");
  const rows = section?.querySelector<HTMLElement>("[data-rows]");
  const list = section?.querySelector<HTMLElement>("[data-brief]");
  const bar = section?.querySelector<HTMLElement>("[data-bar]");
  const done = section?.querySelector<HTMLElement>("[data-done]");
  if (!(section && notes && rows && list && bar && done)) {
    return;
  }
  const pointer = window.matchMedia(
    "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)"
  );
  for (const scene of section.querySelectorAll<HTMLElement>(".vis")) {
    scene.addEventListener("pointermove", (event) => {
      if (!pointer.matches) {
        return;
      }
      const { left, top, width, height } = scene.getBoundingClientRect();
      const x = (event.clientX - left) / width;
      const y = (event.clientY - top) / height;
      scene.style.setProperty("--view-x", String(2 * x - 1));
      scene.style.setProperty("--view-y", String(2 * y - 1));
    });
    scene.addEventListener("pointerleave", () => {
      scene.style.removeProperty("--view-x");
      scene.style.removeProperty("--view-y");
    });
  }

  const notesChat = createChat(notes, false);
  notesChat.showFinished(noteLoops[0] ?? []);
  const rowsTurn = startRows(rows);

  const resetBrief = (finished: boolean) => {
    list.innerHTML = errand;
    for (const item of list.children) {
      item.classList.toggle("is-done", finished);
    }
    bar.style.setProperty("--progress", finished ? "1" : "0");
    done.classList.toggle("is-on", finished);
  };
  resetBrief(isReduced());

  const briefTurn = async (live: () => boolean) => {
    resetBrief(false);
    await wait(900);
    const items = [...list.children];
    await inSequence(items, (item, count) => {
      if (!live()) {
        return;
      }
      item.classList.add("is-done");
      bar.style.setProperty("--progress", String((count + 1) / items.length));
      return wait(900);
    });
    if (!live()) {
      return;
    }
    done.classList.add("is-on");
    await wait(2400);
  };

  let loop = 0;
  whenActive(section, (active) => {
    loop += 1;
    if (!active) {
      notesChat.stop();
      if (isReduced()) {
        notesChat.showFinished(noteLoops[0] ?? []);
        resetBrief(true);
      }
      return;
    }
    const id = loop;
    const live = () => id === loop;
    repeat(live, (turn) =>
      notesChat.play(noteLoops[turn % noteLoops.length] ?? [])
    );
    after(1400, () => repeat(live, rowsTurn));
    after(700, () => repeat(live, () => briefTurn(live)));
  });
};
