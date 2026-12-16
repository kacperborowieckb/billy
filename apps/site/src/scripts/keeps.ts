// "What Billy keeps": three small windows that loop while the section is on
// screen. Notes: something you mentioned comes back when it matters. Still
// open: a new loop lands on top and the others step down. Errand: the steps
// tick and the bar fills. Under reduced motion each rests on its finished
// picture.
import { createChat } from "./chat";
import { startDay } from "./day";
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

interface Story {
  play: () => void;
  stop: () => void;
  finish?: () => void;
}

interface Rest {
  settle?: () => void;
  finish?: () => void;
}

const looping = (
  run: (live: () => boolean) => void,
  { settle, finish }: Rest = {}
): Story => {
  let turn = 0;
  return {
    play() {
      turn += 1;
      const current = turn;
      run(() => current === turn);
    },
    stop() {
      turn += 1;
      settle?.();
    },
    finish,
  };
};

const notesStory = (notes: HTMLElement) => {
  const chat = createChat(notes, false);
  const finish = () => chat.showFinished(noteLoops[0] ?? []);
  finish();
  return looping(
    (live) =>
      repeat(live, (turn) =>
        chat.play(noteLoops[turn % noteLoops.length] ?? [])
      ),
    { settle: () => chat.stop(), finish }
  );
};

const rowsStory = (rows: HTMLElement) => {
  const turn = startRows(rows);
  return looping((live) => after(1400, () => repeat(live, turn)));
};

const errandStory = (
  list: HTMLElement,
  bar: HTMLElement,
  done: HTMLElement
) => {
  const reset = (finished: boolean) => {
    list.innerHTML = errand;
    for (const item of list.children) {
      item.classList.toggle("is-done", finished);
    }
    bar.style.setProperty("--progress", finished ? "1" : "0");
    done.classList.toggle("is-on", finished);
  };
  reset(isReduced());

  const turn = async (live: () => boolean) => {
    reset(false);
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

  return looping((live) => after(700, () => repeat(live, () => turn(live))), {
    finish: () => reset(true),
  });
};

export const startKeeps = () => {
  const day = document.querySelector<HTMLElement>("[data-day]");
  const stage = day?.querySelector<HTMLElement>("[data-stage]");
  const notes = stage?.querySelector<HTMLElement>("[data-notes]");
  const rows = stage?.querySelector<HTMLElement>("[data-rows]");
  const list = stage?.querySelector<HTMLElement>("[data-brief]");
  const bar = stage?.querySelector<HTMLElement>("[data-bar]");
  const done = stage?.querySelector<HTMLElement>("[data-done]");
  if (!(day && stage && notes && rows && list && bar && done)) {
    return;
  }

  const stories = [
    notesStory(notes),
    rowsStory(rows),
    errandStory(list, bar, done),
  ];
  const playing = new Set<Story>();
  let isActive = false;
  let chapter: number | undefined;

  const sync = () => {
    for (const [index, story] of stories.entries()) {
      const isOnStage = chapter === undefined || chapter === index;
      const shouldPlay = isActive && isOnStage;
      if (shouldPlay && !playing.has(story)) {
        playing.add(story);
        story.play();
      } else if (!shouldPlay && playing.delete(story)) {
        story.stop();
      }
      if (isReduced()) {
        story.finish?.();
      }
    }
  };

  startDay(day, stage, (next) => {
    chapter = next;
    sync();
  });
  whenActive(stage, (active) => {
    isActive = active;
    sync();
  });
};
