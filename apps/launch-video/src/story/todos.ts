import type { Outline } from "@repo/pen-billy/curves";
import { handwriting } from "@repo/pen-paper/handwriting";
import type { Handwriting } from "@repo/pen-paper/handwriting";
import { curved } from "@repo/pen-paper/strokes";

export const boxLeft = 366;
const boxSize = 45;
const wordsLeft = boxLeft + 78;
const letterSize = 72;
const firstLine = 400;
const lineStep = 180;

export const lineAt = (index: number) => firstLine + index * lineStep;

export const taskNames = ["call", "lake", "umbrella"] as const;

export type TaskName = (typeof taskNames)[number];

const tasks: Record<TaskName, string> = {
  call: "Call the dentist",
  lake: "Lake weekend",
  umbrella: "Don't forget",
};

const quickWords = [
  "Reply to Tom",
  "Passport slot",
  "Plan my week",
  "Cheaper flights",
  "Anna's birthday",
  "Move my run",
  "Find a plumber",
  "Rent is due",
  "Concert tickets",
  "Cancel the gym",
  "Read 20 minutes",
  "Gift ideas for Mom",
];

export interface Todo {
  line: number;
  words: Handwriting;
  box: Outline;
  check: Outline;
}

const boxOn = (line: number): Outline => [
  [boxLeft, line - boxSize + 1],
  [boxLeft + 2, line - 2],
  [boxLeft + boxSize, line],
  [boxLeft + boxSize - 1, line - boxSize - 1],
  [boxLeft - 3, line - boxSize + 2],
];

const checkOn = (line: number): Outline =>
  curved([
    [boxLeft + 8, line - 28],
    [boxLeft + 14, line - 19],
    [boxLeft + 22, line - 8],
    [boxLeft + 38, line - 42],
    [boxLeft + 66, line - 80],
  ]);

const todoOn = (words: string, index: number): Todo => {
  const line = lineAt(index);
  return {
    line,
    words: handwriting(words, { x: wordsLeft, y: line, size: letterSize }),
    box: boxOn(line),
    check: checkOn(line),
  };
};

export const todos: readonly Todo[] = [
  ...taskNames.map((name) => tasks[name]),
  ...quickWords,
].map(todoOn);

export const lineOf = (name: TaskName) => lineAt(taskNames.indexOf(name));

export const endOfWords = (name: TaskName) =>
  wordsLeft + handwriting(tasks[name], { x: 0, y: 0, size: letterSize }).width;

const forgetsAt = { x: endOfWords("umbrella"), line: lineOf("umbrella") };

export const skidMark: Outline = curved([
  [forgetsAt.x - 14, forgetsAt.line - 44],
  [forgetsAt.x + 16, forgetsAt.line - 50],
  [forgetsAt.x + 58, forgetsAt.line - 74],
  [forgetsAt.x + 104, forgetsAt.line - 82],
]);

const reminderSize = 56;
const reminderLeft = forgetsAt.x + 22;

export const reminder = handwriting("umbrella", {
  x: reminderLeft,
  y: forgetsAt.line,
  size: reminderSize,
});

export const endOfReminder = reminderLeft + reminder.width;
