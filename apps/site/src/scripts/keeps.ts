// "What Billy keeps": three small windows that loop while the section is on
// screen. Notes: something you mentioned comes back when it matters. Still
// open: a new loop lands on top and the others step down. Errand: the steps
// tick and the bar fills. Under reduced motion each rests on its finished
// picture.
import { icons } from "../art";
import type { IconName } from "../art";
import { createChat } from "./chat";
import { task } from "./markup";
import { noteLoops } from "./stories";
import { after, inSequence, repeat, wait } from "./timing";
import { isReduced, whenActive } from "./watch";

const reminders: readonly {
  icon: IconName;
  title: string;
  line: string;
  time: string;
}[] = [
  {
    icon: "email",
    line: "owes you a contract",
    time: "5 days",
    title: "Tom",
  },
  {
    icon: "reminder",
    line: "runs out soon",
    time: "Mon",
    title: "Passport",
  },
  {
    icon: "connector",
    line: "you promised a quote",
    time: "today",
    title: "Plumber",
  },
  {
    icon: "email",
    line: "has not paid you",
    time: "12 days",
    title: "Marta",
  },
  {
    icon: "calendar",
    line: "you said you would call",
    time: "Sunday",
    title: "Mum",
  },
];

const errand = [
  task("Found three places near you", "2 min"),
  task("You said yes", "19:02"),
  task("Table booked", "19:30"),
].join("");

const reminderRow = (item: (typeof reminders)[number], slot: number) => {
  const row = document.createElement("div");
  row.className = "keep-row";
  row.style.setProperty("--slot", String(slot));
  row.innerHTML = `<img class="px" src="${icons[item.icon]}" alt="" width="32" height="32"><span><b>${item.title}</b><small>${item.line}</small></span><time>${item.time}</time>`;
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
  const notesChat = createChat(notes, false);
  notesChat.fill(noteLoops[0] ?? []);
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
        notesChat.fill(noteLoops[0] ?? []);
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
